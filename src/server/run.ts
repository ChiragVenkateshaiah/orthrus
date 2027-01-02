import { clean } from "../text";
import type { Agent } from "../model/types";

/** One line that says what a tool did. The service's text is cleaned like the model's. */
export const toolLine = (event: { name: string; target: string; note: string }) =>
  `[${clean(`${event.name} ${event.target}: ${event.note}`).replaceAll("\n", " ")}]`;

/** Streams the reply to one message, prints it as it arrives and returns the exit code. */
async function send(agent: Agent, content: string, signal: AbortSignal): Promise<number> {
  // True while the answer has not ended its line.
  let open = false;
  for await (const event of agent.stream([{ role: "user", content }], { signal })) {
    if (event.type === "text") {
      const text = clean(event.text);
      process.stdout.write(text);
      if (text) open = !text.endsWith("\n");
    } else if (event.type === "tool") {
      if (open) process.stdout.write("\n");
      open = false;
      console.error(toolLine(event));
    } else if (event.type === "done") {
      process.stdout.write("\n");
      if (event.usage) {
        console.error(`tokens: ${event.usage.inputTokens} in, ${event.usage.outputTokens} out`);
      }
      return 0;
    } else {
      console.error(`\n${event.message}`);
      if (event.usage) console.error(`tokens: ${event.usage.inputTokens} in, ${event.usage.outputTokens} out`);
      return 1;
    }
  }
  console.error("\nStopped.");
  return 130;
}

/** Runs the `run` command and returns the exit code. */
export async function run(agent: Agent, content: string): Promise<number> {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  return send(agent, content, controller.signal);
}
