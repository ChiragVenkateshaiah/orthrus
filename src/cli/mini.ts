// The `mini` command: a line-based chat in the terminal.
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import type { Agent } from "../model/types";
import { Chat, HISTORY_CAP, type Stored, type Writer } from "./chat";
import { KeyReader } from "./keys";
import { clean } from "../text";

export type Terminal = {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?(raw: boolean): unknown };
  stdout: Writer & {
    isTTY?: boolean;
    on?(event: "error", listener: () => void): unknown;
    off?(event: "error", listener: () => void): unknown;
  };
  stderr: Writer;
};

const HELP = `/help      Show this help
/exit      Leave
Ctrl-C     Stop the answer; clear the typed text; leave when the prompt is empty
Ctrl-D     Leave when the prompt is empty
Ctrl-L     Clear the screen
A paste with several lines is one message, shown on one line. Press Enter to send it.
`;

/** Stands for a line break of a paste while it is in the prompt. */
const NEWLINE_MARK = "\u2424";

/** Handles a line that is not a message. */
function command(line: string, err: Writer): "message" | "handled" | "exit" {
  const word = line.trim();
  if (!word) return "handled";
  if (!word.startsWith("/")) return "message";
  if (word === "/exit") return "exit";
  // An unknown command is not repeated, because it can hold a key or control characters.
  err.write(word === "/help" ? HELP : "Unknown command. Type /help.\n");
  return "handled";
}

/** Lets the error of a write that has just failed arrive. */
const settle = () => new Promise(setImmediate);

/**
 * Runs the chat until the user leaves or the input ends, and returns the exit code. The chat also
 * ends, with code 1, when stdout fails, for example because its reader has gone.
 */
export async function mini(agent: Agent, terminal: Terminal, stored?: Stored): Promise<number> {
  const { stdin, stdout, stderr } = terminal;
  const chat = new Chat(agent, stdout, stderr, stored);
  const lost = new AbortController();
  const fail = () => lost.abort();
  stdout.on?.("error", fail);
  try {
    const code = await (stdin.isTTY ? interactive : piped)(chat, terminal, lost.signal);
    await chat.leave();
    await settle(); // The last write can still fail.
    return lost.signal.aborted ? 1 : code;
  } finally {
    stdout.off?.("error", fail);
  }
}

/**
 * Each line of piped input is one message. The first failed answer ends the chat, so that the
 * remaining lines are not sent.
 */
async function piped(chat: Chat, { stdin, stderr }: Terminal, lost: AbortSignal): Promise<number> {
  const lines = createInterface({ input: stdin, terminal: false, crlfDelay: Infinity });
  const controller = new AbortController();
  const interrupt = () => {
    controller.abort();
    lines.close();
  };
  process.on("SIGINT", interrupt);
  lost.addEventListener("abort", interrupt);
  try {
    for await (const line of lines) {
      if (controller.signal.aborted) break;
      const kind = command(line, stderr);
      if (kind === "exit") break;
      if (kind === "handled") continue;
      if ((await chat.send(line, controller.signal)) === "error") return 1;
      await settle(); // Before the next line is sent.
    }
    return controller.signal.aborted ? 130 : 0;
  } finally {
    process.off("SIGINT", interrupt);
    lines.close();
    stdin.pause();
  }
}

function interactive(
  chat: Chat,
  { stdin, stdout, stderr }: Terminal,
  lost: AbortSignal,
): Promise<number> {
  // The prompt and what is typed stay on the terminal when the answers are sent to a file.
  const screen = (stdout.isTTY ? stdout : stderr) as NodeJS.WriteStream;
  // readline gets its input from here, one key at a time.
  const input = new PassThrough();
  const prompt = createInterface({ input, output: screen, terminal: true, prompt: "> " });
  const feed = (keys: string) => void input.emit("data", keys);
  let answering: AbortController | undefined;
  let ignored = false;

  const { promise, resolve } = Promise.withResolvers<number>();
  let left = false;
  const leave = (code: number) => {
    if (left) return;
    left = true;
    answering?.abort();
    keys.close();
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
    process.off("SIGHUP", hangUp);
    stdin.off("data", read);
    stdin.off("end", end);
    stdin.pause();
    prompt.close();
    screen.write("\x1b[?2004l");
    stdin.setRawMode!(false);
    resolve(code);
  };

  const interrupt = () => {
    if (answering) return answering.abort();
    if (prompt.line) return feed("\x05\x15"); // To the end of the line, then delete to its start.
    screen.write("\n");
    leave(0);
  };
  const terminate = () => leave(143);
  const hangUp = () => leave(129);
  const end = () => leave(0);
  lost.addEventListener("abort", () => leave(1));

  const keys = new KeyReader({
    busy: () => answering !== undefined,
    ignored: () => (ignored = true),
    key(key) {
      if (left) return;
      if (key === "\x03") interrupt();
      else if (answering) ignored = true;
      else if (key === "\x04" && !prompt.line) {
        screen.write("\n");
        leave(0);
      } else if (key !== "\x1a") feed(key); // Suspending would leave the terminal in raw mode.
    },
    paste(text) {
      if (left) return;
      const lines = clean(text.replace(/\r\n?/g, "\n")).replace(/\n+$/, "");
      if (lines.length > HISTORY_CAP) {
        stderr.write(`\nThe paste is over ${HISTORY_CAP} characters and was not added.\n`);
        prompt.prompt(true);
      } else if (lines) feed(lines.replaceAll("\n", NEWLINE_MARK));
    },
  });
  const read = (chunk: string | Buffer) => keys.read(String(chunk));

  prompt.on("line", async (line) => {
    const message = line.replaceAll(NEWLINE_MARK, "\n");
    const kind = command(message, stderr);
    if (kind === "exit") return leave(0);
    if (kind === "message") {
      answering = new AbortController();
      await chat.send(message, answering.signal);
      answering = undefined;
      if (left) return;
      if (ignored) stderr.write("What you typed during the answer was ignored.\n");
      ignored = false;
    }
    prompt.prompt();
  });

  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  process.on("SIGHUP", hangUp);
  stdin.setRawMode!(true);
  stdin.setEncoding("utf8");
  screen.write("\x1b[?2004h"); // Ask the terminal to mark pastes.
  stderr.write("Type /help for help, /exit to leave. Each message is a paid request.\n");
  prompt.prompt();
  stdin.on("data", read);
  stdin.on("end", end);
  return promise;
}
