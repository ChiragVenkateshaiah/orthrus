import { OpenAIModel } from "../model/openai";
import type { ModelClient } from "../model/types";

/** C0 and C1 controls and DEL, except tab and newline. */
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** Streams the reply to one message, prints it as it arrives and returns the exit code. */
async function send(model: ModelClient, content: string, signal: AbortSignal): Promise<number> {
  for await (const event of model.stream([{ role: "user", content }], { signal })) {
    if (event.type === "text") {
      // Single characters are removed, so a sequence split across chunks is covered too.
      process.stdout.write(event.text.replace(CONTROLS, ""));
    } else if (event.type === "done") {
      process.stdout.write("\n");
      if (event.usage) {
        console.error(`tokens: ${event.usage.inputTokens} in, ${event.usage.outputTokens} out`);
      }
      return 0;
    } else {
      console.error(`\n${event.message}`);
      return 1;
    }
  }
  console.error("\nStopped.");
  return 130;
}

/** Runs the `run` command and returns the exit code. This is the only code that reads the key. */
export async function run(content: string): Promise<number> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error("OPENAI_API_KEY is not set. Set it in your shell or in the .env file of the Orthrus folder.");
    return 1;
  }
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  let model: ModelClient;
  try {
    model = new OpenAIModel({ apiKey });
  } catch {
    console.error("Could not set up the OpenAI client.");
    return 1;
  }
  return send(model, content, controller.signal);
}
