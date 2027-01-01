import { clean } from "../text";
import type { ModelClient } from "../model/types";
import { createModel } from "./model";

/** Streams the reply to one message, prints it as it arrives and returns the exit code. */
async function send(model: ModelClient, content: string, signal: AbortSignal): Promise<number> {
  for await (const event of model.stream([{ role: "user", content }], { signal })) {
    if (event.type === "text") {
      process.stdout.write(clean(event.text));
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

/** Runs the `run` command and returns the exit code. */
export async function run(content: string): Promise<number> {
  const model = createModel();
  if (!model) return 1;
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  return send(model, content, controller.signal);
}
