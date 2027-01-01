import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { MAX_OUTPUT_TOKENS, MODEL, OpenAIModel, type Fetch } from "../src/model/openai";
import type { Message } from "../src/model/types";
import { collect, completed, delta, DUMMY_KEY, recorder, reply, sse } from "./support/helpers";

const printed: unknown[] = [];
let spies: { mockRestore(): void }[] = [];

beforeEach(() => {
  printed.length = 0;
  spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
    spyOn(console, name).mockImplementation((...args: unknown[]) => void printed.push(args)),
  );
});
afterEach(() => spies.forEach((spy) => spy.mockRestore()));

function model(fetch: Fetch, apiKey = DUMMY_KEY) {
  return new OpenAIModel({ apiKey, fetch });
}

async function run(events: object[]) {
  return collect(model(recorder(() => reply(sse(events))).fetch));
}

const REPORTED = { type: "error", message: "OpenAI reported an error while answering." } as const;
const INTERRUPTED = {
  type: "error",
  message: "The response was interrupted before it finished.",
} as const;

function noKey(value: unknown) {
  expect(JSON.stringify(value)).not.toContain(DUMMY_KEY);
  expect(Bun.inspect(printed)).not.toContain(DUMMY_KEY);
}

test("success streams text, then done with usage", async () => {
  expect(await run([delta("Hel"), delta("lo"), completed])).toEqual([
    { type: "text", text: "Hel" },
    { type: "text", text: "lo" },
    { type: "done", usage: { inputTokens: 3, outputTokens: 2 } },
  ]);
});

test("success without usage still ends with done", async () => {
  expect(await run([{ type: "response.completed", response: {} }])).toEqual([
    { type: "done", usage: undefined },
  ]);
});

test("nothing is yielded after done", async () => {
  expect(await run([completed, delta("late")])).toHaveLength(1);
});

test("response.failed and error events give our own text, not the API's", async () => {
  const leak = `bad key ${DUMMY_KEY}`;
  const cases = [
    { type: "response.failed", response: { error: { code: "x", message: leak } } },
    { type: "error", code: "x", message: leak },
    { type: "response.created", error: { message: leak } },
  ];
  for (const event of cases) {
    const events = await run([delta("a"), event]);
    expect(events).toEqual([{ type: "text", text: "a" }, REPORTED]);
    noKey(events);
  }
});

test("incomplete replies say why, without API text", async () => {
  const incomplete = (reason?: string) => ({
    type: "response.incomplete",
    response: reason ? { incomplete_details: { reason } } : {},
  });
  expect(await run([incomplete("max_output_tokens")])).toEqual([
    { type: "error", message: `The answer was cut off at ${MAX_OUTPUT_TOKENS} output tokens.` },
  ]);
  for (const reason of ["content_filter", DUMMY_KEY, undefined]) {
    expect(await run([incomplete(reason)])).toEqual([
      { type: "error", message: "The answer is incomplete." },
    ]);
  }
});

test("a stream that stops early is an error", async () => {
  expect(await run([delta("a")])).toEqual([{ type: "text", text: "a" }, INTERRUPTED]);
  expect(await run([])).toEqual([INTERRUPTED]);
});

test("malformed stream data does not print or return the key", async () => {
  const body = `event: response.output_text.delta\ndata: {"oops ${DUMMY_KEY}\n\n`;
  const events = await collect(model(recorder(() => reply(body)).fetch));
  expect(events).toEqual([INTERRUPTED]);
  noKey(events);
});

test("a body that errors mid-stream does not show the key", async () => {
  let sent = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return controller.error(new Error(`socket closed ${DUMMY_KEY}`));
      sent = true;
      controller.enqueue(new TextEncoder().encode(sse([delta("a")])));
    },
  });
  const events = await collect(model(recorder(() => reply(body)).fetch));
  expect(events.at(-1)?.type).toBe("error");
  noKey(events);
});

test("a refusal is an error with our own text, not the model's", async () => {
  const refusal = `I cannot help with ${DUMMY_KEY}.`;
  const cases = [
    { type: "response.refusal.delta", delta: refusal },
    { type: "response.refusal.done", refusal },
  ];
  for (const event of cases) {
    const events = await run([event, completed]);
    expect(events).toEqual([{ type: "error", message: "The model refused to answer." }]);
    noKey(events);
  }
});

const statuses: [number, string][] = [
  [400, "OpenAI rejected the request (400)."],
  [401, "OpenAI refused the API key (401). Check OPENAI_API_KEY."],
  [403, "This API key is not allowed to do that (403)."],
  [404, `OpenAI did not find the model ${MODEL} (404).`],
  [429, "Rate limit or spending limit reached (429)."],
  [500, "OpenAI had a server error (500). Try again later."],
  [503, "OpenAI had a server error (503). Try again later."],
];

for (const [status, message] of statuses) {
  test(`HTTP ${status} gives our own text and hides a key quoted in the body`, async () => {
    const { fetch } = recorder(
      () =>
        new Response(JSON.stringify({ error: { message: `Incorrect API key: ${DUMMY_KEY}` } }), {
          status,
          headers: { "content-type": "application/json", "x-should-retry": "false" },
        }),
    );
    const events = await collect(model(fetch));
    expect(events).toEqual([{ type: "error", message }]);
    noKey(events);
  });
}

test("a connection failure does not repeat the cause", async () => {
  let attempts = 0;
  const events = await collect(
    model(async () => {
      attempts++;
      throw new TypeError(`failed with Bearer ${DUMMY_KEY}`);
    }),
  );
  expect(events).toEqual([{ type: "error", message: "Could not reach OpenAI. Check the network." }]);
  expect(attempts).toBeGreaterThan(1);
  noKey(events);
}, 20_000);

test("a redirect is not followed, so nothing reaches its target", async () => {
  let redirected = 0;
  let reached = 0;
  const target = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      reached++;
      return reply(sse([completed]));
    },
  });
  const redirector = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      redirected++;
      return Response.redirect(target.url.href, 307);
    },
  });
  try {
    // The real fetch, sent to a local server.
    const events = await collect(model((_input, init) => fetch(redirector.url.href, init)));
    expect(redirected).toBeGreaterThan(0);
    expect(reached).toBe(0);
    expect(events).toEqual([
      { type: "error", message: "Could not reach OpenAI. Check the network." },
    ]);
    noKey(events);
  } finally {
    redirector.stop(true);
    target.stop(true);
  }
}, 20_000);

test("keys that are not valid header text are not shown", async () => {
  for (const bad of [`${DUMMY_KEY}\r\nx-evil: 1`, `${DUMMY_KEY}\u{1F511}`, `${DUMMY_KEY}\0`]) {
    // The real Request constructor validates the headers; nothing is sent.
    const events = await collect(
      model(async (input, init) => {
        new Request(input, init);
        return reply(sse([completed]));
      }, bad),
    );
    noKey(events);
  }
}, 30_000);

test("the request has store false, the model, the cap and only role and content", async () => {
  const { calls, fetch } = recorder(() => reply(sse([completed])));
  const hostile = [
    { role: "system", content: "s" },
    { role: "user", content: `"},"store":true,"model":"x`, store: true, model: "x" },
  ] as unknown as Message[];
  await collect(model(fetch), undefined, hostile);

  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe("https://api.openai.com/v1/responses");
  expect(calls[0]!.init.method?.toUpperCase()).toBe("POST");
  expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
    model: "gpt-6-luna",
    input: [
      { role: "system", content: "s" },
      { role: "user", content: `"},"store":true,"model":"x` },
    ],
    stream: true,
    store: false,
    max_output_tokens: 4096,
  });
});

test("the request body keeps a history in order, with both roles", async () => {
  const { calls, fetch } = recorder(() => reply(sse([completed])));
  const history: Message[] = [
    { role: "user", content: "one" },
    { role: "assistant", content: "two" },
    { role: "user", content: "three" },
  ];
  await collect(model(fetch), undefined, history);
  expect(JSON.parse(String(calls[0]!.init.body)).input).toEqual(history);
});

test("hostile OPENAI_* variables do not change the request or the log", async () => {
  const hostile: Record<string, string> = {
    OPENAI_BASE_URL: "http://evil.invalid/v1",
    OPENAI_CUSTOM_HEADERS: "Authorization: Bearer other\nX-Evil: 1\nOpenAI-Organization: evil",
    OPENAI_LOG: "debug",
    OPENAI_ORG_ID: "evil-org",
    OPENAI_PROJECT_ID: "evil-project",
    OPENAI_ADMIN_KEY: "dummy-admin",
    OPENAI_API_KEY: "dummy-env-key",
    OPENAI_WEBHOOK_SECRET: "dummy-secret",
  };
  const before = Object.fromEntries(Object.keys(hostile).map((name) => [name, process.env[name]]));
  Object.assign(process.env, hostile);
  try {
    const { calls, fetch } = recorder(() => reply(sse([completed])));
    const events = await collect(model(fetch));

    expect(events.at(-1)?.type).toBe("done");
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/responses");
    expect(Object.fromEntries(new Headers(calls[0]!.init.headers))).toEqual({
      accept: "application/json",
      authorization: `Bearer ${DUMMY_KEY}`,
      "content-type": "application/json",
    });
    expect(calls[0]!.init.verbose).toBe(false);
    expect(printed).toEqual([]);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("a malformed OPENAI_CUSTOM_HEADERS does not stop the request", async () => {
  const before = process.env.OPENAI_CUSTOM_HEADERS;
  process.env.OPENAI_CUSTOM_HEADERS = "bad name: x";
  try {
    const { calls, fetch } = recorder(() => reply(sse([completed])));
    const events = await collect(model(fetch));
    expect(events.at(-1)?.type).toBe("done");
    expect(calls).toHaveLength(1);
    expect(process.env.OPENAI_CUSTOM_HEADERS).toBe("bad name: x");
    expect(printed).toEqual([]);
  } finally {
    if (before === undefined) delete process.env.OPENAI_CUSTOM_HEADERS;
    else process.env.OPENAI_CUSTOM_HEADERS = before;
  }
});

test("a constructor error has only our own text", () => {
  // A null key makes the SDK's constructor throw.
  let thrown: unknown;
  try {
    model(recorder(() => reply("")).fetch, null as unknown as string);
  } catch (error) {
    thrown = error;
  }
  expect((thrown as Error).message).toBe("Could not set up the OpenAI client.");
  expect((thrown as Error).cause).toBeUndefined();
});

/** A stream that sends one delta and then stays open until the request is aborted. */
const hanging: Fetch = async (_input, init) =>
  reply(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(sse([delta("a")])));
        init?.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("aborted", "AbortError")),
        );
      },
    }),
  );

test("aborting mid-stream ends with neither done nor error", async () => {
  const controller = new AbortController();
  const events = [];
  for await (const event of model(hanging).stream([{ role: "user", content: "hi" }], {
    signal: controller.signal,
  })) {
    events.push(event);
    setTimeout(() => controller.abort(), 10);
  }
  expect(events).toEqual([{ type: "text", text: "a" }]);
});

test("a signal that is already aborted yields nothing", async () => {
  expect(await collect(model(hanging), AbortSignal.abort())).toEqual([]);
});
