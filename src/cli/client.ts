// The model for `run` and `mini`: the background service, or a direct call.
import type { Message, ModelClient, ModelEvent } from "../model/types";
import { localFetch, prove } from "../server/local";
import { createModel } from "../server/model";
import { modelEvent, type Registration } from "../server/protocol";
import { readRegistration, stateDir } from "../server/state";
import { ensureService } from "./auto";

const UNPROVEN = "The background service did not prove itself; nothing was sent to it.";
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

/** The service as a model. The registration is read and proven again before every request. */
export class ServiceModel implements ModelClient {
  async *stream(messages: Message[], options: { signal?: AbortSignal } = {}): AsyncGenerator<ModelEvent> {
    const { signal } = options;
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
        body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })) }),
        signal: signal ? AbortSignal.any([signal, left.signal]) : left.signal,
      });
      if (!response.ok || !response.body) {
        yield { type: "error", message: `The background service refused the request (${response.status}).` };
        return;
      }
      for await (const line of lines(response.body)) {
        if (signal?.aborted) return;
        const event = modelEvent.parse(JSON.parse(line));
        yield event;
        if (event.type !== "text") return;
      }
      if (!signal?.aborted) yield { type: "error", message: INTERRUPTED };
    } catch {
      if (!signal?.aborted) yield { type: "error", message: INTERRUPTED };
    } finally {
      left.abort();
    }
  }
}

/**
 * The model for `run` and `mini`. Says on stderr which way is used. A number is the exit code when
 * there is no way.
 */
export async function pickModel(): Promise<ModelClient | number> {
  const ensured = await ensureService();
  if (ensured.kind === "interrupted") return ensured.code;
  if (ensured.kind === "service") {
    console.error(`Using the background service (process ${ensured.service.pid}).`);
    return new ServiceModel();
  }
  return createModel() ?? 1;
}
