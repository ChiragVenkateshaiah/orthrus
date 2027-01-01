export type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type Usage = {
  inputTokens: number;
  outputTokens: number;
};

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; arguments: string };

/** What a model is given: the conversation and, within one message, its tool calls and results. */
export type ModelInput =
  | Message
  /** `raw` is the provider's own output, replayed unchanged to the same provider. */
  | { role: "step"; raw: unknown[] }
  | { role: "tool"; callId: string; output: string };

/**
 * A stream ends with one `done`, `calls` or `error`. A stream stopped by its signal ends with none.
 */
export type ModelEvent =
  | { type: "text"; text: string }
  | { type: "calls"; calls: ToolCall[]; raw: unknown[]; usage?: Usage }
  | { type: "done"; usage?: Usage }
  | { type: "error"; message: string };

export interface ModelClient {
  stream(input: ModelInput[], options?: { signal?: AbortSignal; tools?: ToolSpec[] }): AsyncIterable<ModelEvent>;
}

/** What a client sees. A stream ends with one `done` or `error`, or with none when stopped. */
export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; target: string; ok: boolean; note: string }
  | { type: "done"; usage?: Usage }
  | { type: "error"; message: string; usage?: Usage };

/** Where the turn is saved: the session, and how many turns the client knows in it. */
export type Save = { session: string; after: number };

export interface Agent {
  stream(messages: Message[], options?: { signal?: AbortSignal; save?: Save }): AsyncIterable<AgentEvent>;
}
