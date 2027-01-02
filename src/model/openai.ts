import OpenAI, { APIConnectionError, APIError } from "openai";
import type { ResponseInputItem, ResponseOutputItem } from "openai/resources/responses/responses";
import type { ModelClient, ModelEvent, ModelInput, ToolSpec } from "./types";

export const MODEL = "gpt-6-luna";
export const MAX_OUTPUT_TOKENS = 4096;
const BASE_URL = "https://api.openai.com/v1";

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const INTERRUPTED = "The response was interrupted before it finished.";
const REPORTED = "OpenAI reported an error while answering.";
const REFUSED = "The model refused to answer.";
const SETUP_FAILED = "Could not set up the OpenAI client.";

/**
 * Error text is our own. Nothing from the API or the SDK is repeated, because it can quote the
 * key.
 */
function describe(error: unknown, started: boolean): string {
  if (error instanceof APIConnectionError) return "Could not reach OpenAI. Check the network.";
  if (error instanceof APIError) {
    const status: number | undefined = error.status;
    if (status === undefined) return REPORTED;
    if (status === 401) return "OpenAI refused the API key (401). Check OPENAI_API_KEY.";
    if (status === 403) return "This API key is not allowed to do that (403).";
    if (status === 404) return `OpenAI did not find the model ${MODEL} (404).`;
    if (status === 429) return "Rate limit or spending limit reached (429).";
    if (status >= 500) return `OpenAI had a server error (${status}). Try again later.`;
    return `OpenAI rejected the request (${status}).`;
  }
  return started ? INTERRUPTED : "The request to OpenAI failed.";
}

/**
 * The SDK has no option to ignore OPENAI_CUSTOM_HEADERS, and a malformed value makes its
 * constructor throw an error that quotes it. The variable is hidden while the client is built.
 * The SDK's error is dropped, because it can quote the environment.
 */
function createClient(options: ConstructorParameters<typeof OpenAI>[0]): OpenAI {
  const custom = process.env.OPENAI_CUSTOM_HEADERS;
  delete process.env.OPENAI_CUSTOM_HEADERS;
  try {
    return new OpenAI(options);
  } catch {
    throw new Error(SETUP_FAILED);
  } finally {
    if (custom !== undefined) process.env.OPENAI_CUSTOM_HEADERS = custom;
  }
}

function items(input: ModelInput): ResponseInputItem[] {
  switch (input.role) {
    case "step":
      return input.raw as ResponseInputItem[];
    case "tool":
      return [{ type: "function_call_output", call_id: input.callId, output: input.output }];
    default:
      return [{ role: input.role, content: input.content }];
  }
}

export class OpenAIModel implements ModelClient {
  private readonly client: OpenAI;

  constructor(options: { apiKey: string; fetch?: Fetch }) {
    const { apiKey } = options;
    const send: Fetch = options.fetch ?? fetch;
    // Every option that the SDK would otherwise read from an OPENAI_* variable is set here.
    this.client = createClient({
      apiKey,
      adminAPIKey: null,
      organization: null,
      project: null,
      webhookSecret: null,
      baseURL: BASE_URL,
      logLevel: "off",
      // Only these headers are sent, whatever the SDK adds.
      // `verbose: false` stops BUN_CONFIG_VERBOSE_FETCH from printing the key.
      // `tls` keeps the certificate check on under NODE_TLS_REJECT_UNAUTHORIZED=0.
      // `redirect: "error"` keeps the request from being sent anywhere else.
      fetch: (input, init) =>
        send(input, {
          ...init,
          headers: {
            accept: "application/json",
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          verbose: false,
          tls: { rejectUnauthorized: true },
          redirect: "error",
        } as RequestInit),
    });
  }

  async *stream(
    input: ModelInput[],
    options: { signal?: AbortSignal; tools?: ToolSpec[] } = {},
  ): AsyncGenerator<ModelEvent> {
    const { signal, tools } = options;
    // The finished output items, which a tool call must send back.
    const output: [number, ResponseOutputItem][] = [];
    let started = false;
    try {
      const events = await this.client.responses.create(
        {
          model: MODEL,
          input: input.flatMap(items),
          stream: true,
          store: false,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          ...(tools && {
            tools: tools.map((tool) => ({ type: "function" as const, strict: true, ...tool })),
            parallel_tool_calls: false,
            // Without stored responses, reasoning goes back only as encrypted content.
            include: ["reasoning.encrypted_content" as const],
          }),
        },
        { signal },
      );
      started = true;
      for await (const event of events) {
        if (signal?.aborted) return;
        switch (event.type) {
          case "response.output_text.delta":
            yield { type: "text", text: event.delta };
            break;
          case "response.output_item.done":
            output.push([event.output_index, event.item]);
            break;
          case "response.refusal.delta":
          case "response.refusal.done":
            yield { type: "error", message: REFUSED };
            return;
          case "response.completed": {
            const used = event.response.usage;
            const usage = used && { inputTokens: used.input_tokens, outputTokens: used.output_tokens };
            const raw = output.sort(([a], [b]) => a - b).map(([, item]) => item);
            const calls = raw
              .filter((item) => item.type === "function_call")
              .map((item) => ({ id: item.call_id, name: item.name, arguments: item.arguments }));
            yield calls.length ? { type: "calls", calls, raw, usage } : { type: "done", usage };
            return;
          }
          case "response.incomplete":
            yield {
              type: "error",
              message:
                event.response.incomplete_details?.reason === "max_output_tokens"
                  ? `The answer was cut off at ${MAX_OUTPUT_TOKENS} output tokens.`
                  : "The answer is incomplete.",
            };
            return;
          case "response.failed":
          case "error":
            yield { type: "error", message: REPORTED };
            return;
        }
      }
      // The SDK ends the stream without an error when the signal aborts it.
      if (!signal?.aborted) yield { type: "error", message: INTERRUPTED };
    } catch (error) {
      if (!signal?.aborted) yield { type: "error", message: describe(error, started) };
    }
  }
}
