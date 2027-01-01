import type { ModelClient, ModelEvent, ModelInput, ToolSpec } from "./types";

/**
 * Plays a script and records what it was given. With a list of scripts, call N plays script N and
 * the last one repeats.
 */
export class FakeModel implements ModelClient {
  readonly requests: ModelInput[][] = [];
  readonly tools: (ToolSpec[] | undefined)[] = [];
  private readonly scripts: ModelEvent[][];

  constructor(script: ModelEvent[] | ModelEvent[][]) {
    this.scripts = Array.isArray(script[0]) ? (script as ModelEvent[][]) : [script as ModelEvent[]];
  }

  async *stream(
    input: ModelInput[],
    options: { signal?: AbortSignal; tools?: ToolSpec[] } = {},
  ): AsyncGenerator<ModelEvent> {
    const script = this.scripts[Math.min(this.requests.length, this.scripts.length - 1)]!;
    this.requests.push([...input]);
    this.tools.push(options.tools);
    for (const event of script) {
      if (options.signal?.aborted) return;
      yield event;
    }
  }
}
