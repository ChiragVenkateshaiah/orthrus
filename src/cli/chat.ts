// The turns of `mini` and their history. The service saves them (ADR 0004).
import type { Message, Save, Agent } from "../model/types";
import { toolLine } from "../server/run";
import { clean } from "../text";

/** The most characters of conversation that one request sends. */
export const HISTORY_CAP = 100_000;

export type Writer = { write(text: string): unknown };
/** A saved chat to go on with; a new one has no turns. */
type Turn = { user: string; answer: string };
export type Stored = {
  session: string;
  turns: Turn[];
  /** The turns as they are saved now; none for a session that is not saved yet. */
  reload?: () => Promise<Turn[]>;
};
export type Outcome = "done" | "error" | "stopped";

/**
 * The messages to send: the history, without as many of its oldest turns as the cap needs, and the
 * next message. Nothing is returned when the next message alone is over the cap.
 */
export function fit(history: Message[], next: Message): Message[] | undefined {
  if (next.content.length > HISTORY_CAP) return;
  let size = history.reduce((sum, message) => sum + message.content.length, next.content.length);
  let start = 0;
  // A turn is a user message and its answer.
  for (; size > HISTORY_CAP; start += 2) {
    size -= history[start]!.content.length + history[start + 1]!.content.length;
  }
  return [...history.slice(start), next];
}

export class Chat {
  history: Message[] = [];
  private told = false;
  /** Set when turns are saved; `after` counts the saved ones. */
  private save?: Save;
  private reload?: Stored["reload"];
  /** The message of a turn that did not end with `done`, which the service may have saved. */
  private unsure?: string;

  constructor(
    private readonly agent: Agent,
    private readonly out: Writer,
    private readonly err: Writer,
    stored?: Stored,
  ) {
    if (stored) {
      this.save = { session: stored.session, after: stored.turns.length };
      this.reload = stored.reload;
      this.history = stored.turns.flatMap(({ user, answer }) => [
        { role: "user" as const, content: user },
        { role: "assistant" as const, content: answer },
      ]);
    }
  }

  /** Takes over a turn that was saved although it was stopped, or its reply was lost. */
  private async recount() {
    const { save, unsure } = this;
    if (!save || !this.reload || unsure === undefined) return;
    let turns: Turn[];
    try {
      turns = await this.reload();
    } catch {
      return; // The next send is refused if the counts differ, and this runs again.
    }
    this.unsure = undefined;
    const last = turns.at(-1);
    if (turns.length !== save.after + 1 || last?.user !== unsure) return;
    this.history.push({ role: "user", content: last.user }, { role: "assistant", content: last.answer });
    this.save = { ...save, after: turns.length };
    this.err.write(`The stopped turn had already been saved, in session ${save.session}.\n`);
  }

  /** Says so when a new chat that would be saved is left with no turn in it. */
  async leave() {
    await this.recount();
    if (this.save?.after === 0) this.err.write("Nothing was saved.\n");
  }

  /** Asks with this chat as context. The question and the answer are not saved or kept. */
  ask(agent: Agent, question: string, signal: AbortSignal): Promise<Outcome> {
    const side = new Chat(agent, this.out, this.err);
    side.history = this.history;
    side.told = this.told; // The note on old turns is not repeated.
    return side.send(question, signal);
  }

  /** Streams one answer. The turn joins the history only if the answer is complete. */
  async send(content: string, signal: AbortSignal): Promise<Outcome> {
    await this.recount();
    const next: Message = { role: "user", content };
    const messages = fit(this.history, next);
    if (!messages) {
      this.err.write(`The message is over ${HISTORY_CAP} characters and was not sent.\n`);
      return "error";
    }
    if (!this.told && messages.length <= this.history.length) {
      this.told = true;
      this.err.write(`Over ${HISTORY_CAP} characters: the oldest turns are no longer sent.\n`);
    }
    let answer = "";
    this.unsure = content;
    // True while the answer has not ended its line.
    let open = false;
    try {
      for await (const event of this.agent.stream(messages, { signal, save: this.save })) {
        if (signal.aborted) break;
        if (event.type === "text") {
          answer += event.text;
          const text = clean(event.text);
          this.out.write(text);
          if (text) open = !text.endsWith("\n");
        } else if (event.type === "tool") {
          // The history keeps the final answer only.
          answer = "";
          if (open) this.out.write("\n");
          open = false;
          this.err.write(`${toolLine(event)}\n`);
        } else if (event.type === "done") {
          this.unsure = undefined;
          this.history = [...messages, { role: "assistant", content: answer }];
          this.out.write("\n");
          if (this.save) {
            if (this.save.after === 0) this.err.write(`Saved as session ${this.save.session}.\n`);
            this.save = { ...this.save, after: this.save.after + 1 };
          }
          if (event.usage) {
            this.err.write(`tokens: ${event.usage.inputTokens} in, ${event.usage.outputTokens} out\n`);
          }
          return "done";
        } else {
          this.err.write(`\n${event.message}\n`);
          if (event.usage) {
            this.err.write(`tokens: ${event.usage.inputTokens} in, ${event.usage.outputTokens} out\n`);
          }
          return "error";
        }
      }
    } catch {
      // The error is not printed, because it can quote the key.
      if (!signal.aborted) {
        this.err.write("\nThe request failed.\n");
        return "error";
      }
    }
    this.err.write("\nStopped.\n");
    return "stopped";
  }
}
