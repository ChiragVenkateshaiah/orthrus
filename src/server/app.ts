// The HTTP server of the background service (ADR 0002). It logs nothing.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Agent, AgentEvent, Message, ModelClient, Save } from "../model/types";
import { LocalAgent } from "./agent";
import { projectFolder } from "./folder";
import type { Store } from "./store";
import { challengeRequest, HOST, MAX_BODY, proof, streamRequest } from "./protocol";

type Env = { Bindings: { server: ReturnType<typeof Bun.serve>; request: Request } };

export type Service = {
  url: string;
  token: string;
  /** Ends the open streams, refuses new requests and closes the server. */
  stop(): Promise<void>;
};

/** A challenge is one short nonce, and it is read before the token is checked. */
const MAX_CHALLENGE = 1024;
const STOPPED = "The service was stopped.";
const FAILED = "The request failed.";
const NOT_SAVED = "The answer was not saved.";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Saves the turn before it is reported complete. Only the text after the last tool is the answer. */
function saving(agent: Agent, store: Store, save: Save, folder: string | null): Agent {
  return {
    async *stream(messages, options) {
      let answer = "";
      for await (const event of agent.stream(messages, options)) {
        if (event.type === "text") answer += event.text;
        else if (event.type === "tool") answer = "";
        else if (event.type === "done") {
          let saved = false;
          try {
            saved = store.add(save.session, folder, save.after, { user: messages.at(-1)!.content, answer });
          } catch {
            // Reported below.
          }
          if (!saved) return void (yield { type: "error", message: NOT_SAVED, usage: event.usage });
        }
        yield event;
      }
    },
  };
}

const digest = (text: string) => createHash("sha256").update(text).digest();

async function json(request: { json(): Promise<unknown> }): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/**
 * Serves `model` on a random loopback port with a new token. `onStopRequest` runs after an
 * authenticated stop request; the caller then calls `stop()` and removes its files.
 */
export function serve(model: ModelClient, onStopRequest: () => void, store?: Store): Service {
  const token = randomBytes(32).toString("hex");
  const authorization = digest(`Bearer ${token}`);
  const streams = new Set<() => void>();
  let stopping = false;
  let port = 0;

  /** One event per line. The model's request ends when the client goes away. */
  function reply(agent: Agent, messages: Message[], gone: AbortSignal): Response {
    const upstream = new AbortController();
    const encoder = new TextEncoder();
    let events: AsyncIterator<AgentEvent>;
    let out: ReadableStreamDefaultController<Uint8Array>;
    let over = false;

    const write = (event: AgentEvent) => out.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    const finish = (last?: AgentEvent) => {
      if (over) return;
      over = true;
      streams.delete(stop);
      gone.removeEventListener("abort", leave);
      try {
        if (last) write(last);
        out.close();
      } catch {
        // The client has gone.
      }
      upstream.abort();
    };
    const stop = () => finish({ type: "error", message: STOPPED });
    const leave = () => finish();

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        out = controller;
        streams.add(stop);
        gone.addEventListener("abort", leave);
        if (gone.aborted) return leave();
        events = agent.stream(messages, { signal: upstream.signal })[Symbol.asyncIterator]();
      },
      async pull() {
        try {
          const next = await events.next();
          if (over) return;
          if (next.done) return finish();
          write(next.value);
          if (next.value.type === "done" || next.value.type === "error") finish();
        } catch {
          // The error is not passed on, because it can quote the key.
          finish({ type: "error", message: FAILED });
        }
      },
      cancel() {
        over = true;
        streams.delete(stop);
        upstream.abort();
      },
    });
    return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
  }

  const app = new Hono<Env>();
  // Before every route, the challenge included: a web page that reaches this port through another
  // name sends that name as Host, and a page of another site sends Origin.
  app.use(async (c, next) => {
    if (c.req.header("host") !== `${HOST}:${port}`) return c.text("Refused.", 403);
    if (c.req.header("origin") !== undefined) return c.text("Refused.", 403);
    if (stopping) return c.text("Stopping.", 503);
    await next();
  });
  const upTo = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.text("The request is too large.", 413) });
  app.post("/challenge", upTo(MAX_CHALLENGE), async (c) => {
    const parsed = challengeRequest.safeParse(await json(c.req));
    if (!parsed.success) return c.text("Bad request.", 400);
    return c.json({ proof: proof(token, parsed.data.nonce, port) });
  });
  // Every other path needs the token, which is read from this header only.
  app.use(async (c, next) => {
    const given = digest(c.req.header("authorization") ?? "");
    if (!timingSafeEqual(given, authorization)) return c.text("Unauthorized.", 401);
    await next();
  });
  app.post("/stream", upTo(MAX_BODY), async (c) => {
    const parsed = streamRequest.safeParse(await json(c.req));
    if (!parsed.success) return c.text("Bad request.", 400);
    if (stopping) return c.text("Stopping.", 503);
    const { folder, messages, save } = parsed.data;
    const allowed = folder === undefined ? undefined : projectFolder(folder);
    if (folder !== undefined && !allowed) return c.text("Bad request.", 400);
    let agent: Agent = new LocalAgent(model, allowed);
    if (save) {
      if (!store) return c.text("Sessions are not available.", 503);
      if (messages.at(-1)!.role !== "user") return c.text("Bad request.", 400);
      // Checked before the model is paid for.
      if (!store.matches(save.session, allowed ?? null, save.after)) return c.text("Conflict.", 409);
      agent = saving(agent, store, save, allowed ?? null);
    }
    // The answer can be quiet for longer than the server's idle timeout.
    c.env.server.timeout(c.env.request, 0);
    return reply(agent, messages, c.env.request.signal);
  });
  app.get("/sessions", (c) =>
    store ? c.json({ sessions: store.list() }) : c.text("Sessions are not available.", 503),
  );
  app.on(["GET", "DELETE"], "/sessions/:id", (c) => {
    if (!store) return c.text("Sessions are not available.", 503);
    const id = c.req.param("id");
    if (!ID.test(id)) return c.text("Bad request.", 400);
    if (c.req.method === "DELETE") {
      return store.remove(id) ? c.json({ id }) : c.text("Not found.", 404);
    }
    const session = store.get(id);
    return session ? c.json(session) : c.text("Not found.", 404);
  });
  app.post("/stop", (c) => {
    stopping = true;
    for (const stop of [...streams]) stop();
    // The reply goes out first.
    setTimeout(onStopRequest, 20);
    return c.json({ stopping: true });
  });
  app.notFound((c) => c.text("Not found.", 404));
  app.onError((_, c) => c.text(FAILED, 500));

  const server = Bun.serve({
    hostname: HOST,
    port: 0,
    development: false,
    maxRequestBodySize: MAX_BODY,
    fetch: (request, server) => app.fetch(request, { server, request }),
    error: () => new Response(FAILED, { status: 500 }),
  });
  port = server.port!;

  return {
    url: `http://${HOST}:${port}`,
    token,
    async stop() {
      stopping = true;
      for (const stop of [...streams]) stop();
      // Give the last lines a moment to leave, then close what is still open.
      await Promise.race([server.stop(), Bun.sleep(500)]);
      await server.stop(true);
    },
  };
}
