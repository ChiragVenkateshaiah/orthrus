export type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type Usage = {
  inputTokens: number;
  outputTokens: number;
};

/** A stream ends with one `done` or one `error`. A stream stopped by its signal ends with neither. */
export type ModelEvent =
  | { type: "text"; text: string }
  | { type: "done"; usage?: Usage }
  | { type: "error"; message: string };

export interface ModelClient {
  stream(messages: Message[], options?: { signal?: AbortSignal }): AsyncIterable<ModelEvent>;
}
