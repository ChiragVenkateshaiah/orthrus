import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Fetch } from "../../src/model/openai";
import type { Message, ModelClient, ModelEvent } from "../../src/model/types";

/** Obviously fake; never a real key. */
export const DUMMY_KEY = "dummy-key-not-real-0000";
export const ROOT = join(import.meta.dir, "..", "..");
export const HELLO: Message[] = [{ role: "user", content: "hi" }];

/** For a test of direct calls: turns automatic use of the service off in a temporary home. */
export function directOnly(home: string) {
  const dir = join(home, ".local", "state", "orthrus");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "service.disabled"), "", { mode: 0o600 });
}

export async function collect(model: ModelClient, signal?: AbortSignal, messages = HELLO) {
  const events: ModelEvent[] = [];
  for await (const event of model.stream(messages, { signal })) events.push(event);
  return events;
}

export function sse(events: object[]): string {
  return events
    .map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join("");
}

export function reply(body: string | ReadableStream<Uint8Array>): Response {
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

export const delta = (text: string) => ({ type: "response.output_text.delta", delta: text });
export const completed = {
  type: "response.completed",
  response: { usage: { input_tokens: 3, output_tokens: 2 } },
};

export type Call = { url: string; init: RequestInit & { verbose?: unknown } };

export function recorder(respond: () => Response) {
  const calls: Call[] = [];
  const fetch: Fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond();
  };
  return { calls, fetch };
}
