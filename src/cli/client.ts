// The agent for `run` and `mini`: the background service, or a direct call.
import type { Agent, AgentEvent, Message, Save } from "../model/types";
import { LocalAgent } from "../server/agent";
import { currentFolder } from "../server/folder";
import { clean } from "../text";
import { localFetch, prove } from "../server/local";
import { createModel } from "../server/model";
import { agentEvent, type Registration } from "../server/protocol";
import { readRegistration, stateDir } from "../server/state";
import { ensureService } from "./auto";

const UNPROVEN = "The background service did not prove itself; nothing was sent to it.";
const CONFLICT = "This session was changed or deleted elsewhere. Start mini again.";
const INTERRUPTED = "The response was interrupted before it finished.";

export type Found =
  | { kind: "none" }
  | { kind: "unsafe" }
  | { kind: "unproven"; service: Registration }
  | { kind: "running"; service: Registration };

export async function findService(): Promise<Found> {
  const dir = stateDir();
  if (!dir) return { kind: "none" };
  const read = readRegistration(dir);
  if (read.kind !== "found") return read;
  const service = read.registration;
  return { kind: (await prove(service)) ? "running" : "unproven", service };
}

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body) {
    const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = parts.pop()!;
    yield* parts;
  }
}

/** The service as an agent. The registration is read and proven again before every request. */
export class ServiceAgent implements Agent {
  constructor(private readonly folder?: string) {}

  async *stream(messages: Message[], options: { signal?: AbortSignal; save?: Save } = {}): AsyncGenerator<AgentEvent> {
    const { signal, save } = options;
    const dir = stateDir();
    const read = dir ? readRegistration(dir) : undefined;
    const service = read?.kind === "found" ? read.registration : undefined;
    // The token and the messages are sent only after this.
    if (!service || !(await prove(service, signal))) {
      if (!signal?.aborted) yield { type: "error", message: UNPROVEN };
      return;
    }
    if (signal?.aborted) return;
    // Aborted when this generator is left, so that the service stops the model's request.
    const left = new AbortController();
    try {
      const response = await localFetch(`${service.url}/stream`, {
        method: "POST",
        headers: { authorization: `Bearer ${service.token}`, "content-type": "application/json" },
        body: JSON.stringify({
          messages: messages.map(({ role, content }) => ({ role, content })),
          folder: this.folder,
          save,
        }),
        signal: signal ? AbortSignal.any([signal, left.signal]) : left.signal,
      });
      if (response.status === 409) {
        yield { type: "error", message: CONFLICT };
        return;
      }
      if (!response.ok || !response.body) {
        yield { type: "error", message: `The background service refused the request (${response.status}).` };
        return;
      }
      for await (const line of lines(response.body)) {
        if (signal?.aborted) return;
        const event = agentEvent.parse(JSON.parse(line));
        yield event;
        if (event.type === "done" || event.type === "error") return;
      }
      if (!signal?.aborted) yield { type: "error", message: INTERRUPTED };
    } catch {
      if (!signal?.aborted) yield { type: "error", message: INTERRUPTED };
    } finally {
      left.abort();
    }
  }
}

function say(folder: string | undefined) {
  console.error(
    folder
      ? `The model can read files in ${clean(folder).replaceAll("\n", "")}; what it reads goes to OpenAI.`
      : "File reading is off in this folder.",
  );
}

export type Picked = {
  agent: Agent;
  /** The agent for a side question: no folder, so no tools. */
  side: Agent;
  /** The folder that tools may read. */
  folder: string | undefined;
  /** Set when the background service is used; only then are chats saved. */
  service?: Registration;
};

/**
 * The agent for `run` and `mini`. Says on stderr which way is used and what can be read. A number
 * is the exit code when there is no way.
 */
export async function pickAgent(): Promise<Picked | number> {
  const ensured = await ensureService();
  if (ensured.kind === "interrupted") return ensured.code;
  const folder = currentFolder();
  if (ensured.kind === "service") {
    const { service } = ensured;
    console.error(`Using the background service (process ${service.pid}).`);
    say(folder);
    return { agent: new ServiceAgent(folder), side: new ServiceAgent(), folder, service };
  }
  const model = createModel();
  if (!model) return 1;
  say(folder);
  return { agent: new LocalAgent(model, folder), side: new LocalAgent(model), folder };
}
