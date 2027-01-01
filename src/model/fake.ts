import type { Message, ModelClient, ModelEvent } from "./types";

/** Plays the same script for every call and records the messages it was given. */
export class FakeModel implements ModelClient {
  readonly requests: Message[][] = [];

  constructor(private readonly script: ModelEvent[]) {}

  async *stream(messages: Message[], options: { signal?: AbortSignal } = {}): AsyncGenerator<ModelEvent> {
    this.requests.push([...messages]);
    for (const event of this.script) {
      if (options.signal?.aborted) return;
      yield event;
    }
  }
}
