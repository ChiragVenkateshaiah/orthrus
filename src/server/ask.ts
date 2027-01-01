import { OpenAIModel } from "../model/openai";
import type { ModelClient } from "../model/types";

/** C0 and C1 controls and DEL, except tab and newline. */
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** Sends one message, prints the answer as it arrives and returns the exit code. */
async function ask(model: ModelClient, content: string, signal: AbortSignal): Promise<number> {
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

async function main(): Promise<number> {
  const content = process.argv.slice(2).join(" ").trim();
  if (!content) {
    console.error('Usage: bun run ask "your message"');
    return 2;
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error("OPENAI_API_KEY is not set. Set it in your shell or in a local .env file.");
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
  return ask(model, content, controller.signal);
}

process.exitCode = await main();
