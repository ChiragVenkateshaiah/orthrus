// `mini` in this process with a scripted model. No key, no network and no real terminal.
import { expect, spyOn, test } from "bun:test";
import { PassThrough } from "node:stream";
import { Chat, fit, HISTORY_CAP } from "../src/cli/chat";
import { KeyReader, PASTE_END, PASTE_START } from "../src/cli/keys";
import { mini } from "../src/cli/mini";
import { FakeModel } from "../src/model/fake";
import { LocalAgent } from "../src/server/agent";
import type { Agent, Message, ModelClient, ModelEvent } from "../src/model/types";

const DONE: ModelEvent = { type: "done", usage: { inputTokens: 3, outputTokens: 2 } };

function sink() {
  const out = { text: "", write: (text: string) => void (out.text += text) };
  return out;
}

/** Answers "ok", except: "fail" is an error and "hang" stays open until it is aborted. */
function scripted() {
  const requests: Message[][] = [];
  const signals: AbortSignal[] = [];
  const model: ModelClient = {
    async *stream(messages, { signal } = {}) {
      requests.push([...(messages as Message[])]);
      signals.push(signal!);
      const { content } = messages.at(-1) as Message;
      yield { type: "text", text: "o" };
      if (content === "fail") return void (yield { type: "error", message: "It failed." });
      if (content === "hang") {
        await new Promise((resolve) => signal!.addEventListener("abort", resolve));
        return;
      }
      yield { type: "text", text: "k" };
      yield DONE;
    },
  };
  const sent = () => requests.map((messages) => messages.map((message) => message.content));
  return { model: new LocalAgent(model), requests, signals, sent };
}

const user = (content: string): Message => ({ role: "user", content });
const answer = (content: string): Message => ({ role: "assistant", content });

test("the history cap drops the oldest whole turns", () => {
  const half = "x".repeat(HISTORY_CAP / 2);
  const history = [user("a"), answer(half), user("b"), answer("c")];
  expect(fit(history, user("d"))).toHaveLength(5);
  expect(fit(history, user(half.slice(3)))).toHaveLength(5); // Exactly at the cap.
  expect(fit(history, user(half))).toEqual([user("b"), answer("c"), user(half)]);
  expect(fit(history, user(half + half))).toEqual([user(half + half)]);
  expect(fit(history, user(half + half + "x"))).toBeUndefined();
});

test("dropped turns are reported once, and no request is over the cap", async () => {
  const { model, requests } = scripted();
  const err = sink();
  const chat = new Chat(model, sink(), err);
  const long = "x".repeat(HISTORY_CAP * 0.6);
  for (let turn = 0; turn < 3; turn++) await chat.send(long, new AbortController().signal);
  expect(requests.map((messages) => messages.length)).toEqual([1, 1, 1]);
  expect(err.text.split("oldest turns")).toHaveLength(2);
  expect(await chat.send("x".repeat(HISTORY_CAP + 1), new AbortController().signal)).toBe("error");
  expect(requests).toHaveLength(3);
  expect(chat.history).toHaveLength(2);
});

test("only a complete turn joins the history", async () => {
  const { model, sent } = scripted();
  const chat = new Chat(model, sink(), sink());
  const live = () => new AbortController().signal;
  expect(await chat.send("one", live())).toBe("done");
  expect(await chat.send("fail", live())).toBe("error");
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 5);
  expect(await chat.send("hang", controller.signal)).toBe("stopped");
  await chat.send("two", live());
  expect(sent().at(-1)).toEqual(["one", "ok", "two"]);
});

test("a model that throws or ends early leaves no history, and its error is not printed", async () => {
  for (const model of [
    new FakeModel([{ type: "text", text: "a" }]),
    { stream: () => { throw new Error("secret-in-error"); } },
  ] satisfies ModelClient[]) {
    const err = sink();
    const chat = new Chat(new LocalAgent(model), sink(), err);
    expect(await chat.send("hi", new AbortController().signal)).not.toBe("done");
    expect(chat.history).toEqual([]);
    expect(err.text).not.toContain("secret-in-error");
  }
});

test("control characters are not printed, but the history keeps the answer", async () => {
  const out = sink();
  const model = new FakeModel([{ type: "text", text: "a\x1b[2J\x07b" }, DONE]);
  const chat = new Chat(new LocalAgent(model), out, sink());
  await chat.send("hi", new AbortController().signal);
  expect(out.text).toBe("a[2Jb\n");
  expect(chat.history[1]).toEqual(answer("a\x1b[2J\x07b"));
});

async function pipe(input: string) {
  const { model, sent } = scripted();
  const stdin = new PassThrough();
  const stdout = sink();
  const stderr = sink();
  stdin.end(input);
  const code = await mini(model, { stdin, stdout, stderr });
  return { code, out: stdout.text, err: stderr.text, sent: sent() };
}

test("piped lines are turns; empty lines and unknown commands are not sent", async () => {
  const result = await pipe("one\n\n   \n/nope secret\n/help\r\ntwo");
  expect(result.code).toBe(0);
  expect(result.sent).toEqual([["one"], ["one", "ok", "two"]]);
  expect(result.out).toBe("ok\nok\n");
  expect(result.err).toContain("Unknown command.");
  expect(result.err).toContain("Ctrl-L");
  expect(result.err).toContain("tokens: 3 in, 2 out");
  expect(result.err).not.toContain("secret");
});

test("piped input stops at /exit, at the first failure, and at an empty end", async () => {
  expect((await pipe("one\n/exit\ntwo\n")).sent).toEqual([["one"]]);
  const failed = await pipe("fail\ntwo\n");
  expect([failed.code, failed.sent]).toEqual([1, [["fail"]]]);
  expect((await pipe("")).code).toBe(0);
});

/** A stand-in for a terminal. `type` sends one chunk and lets the chat react to it. */
function terminal() {
  const { model, sent, signals } = scripted();
  const raw: boolean[] = [];
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: (on: boolean) => raw.push(on),
  });
  const screen = Object.assign(new PassThrough(), { isTTY: true, columns: 80, rows: 24 });
  let shown = "";
  screen.on("data", (data) => (shown += data));
  const stderr = sink();
  const code = mini(model, { stdin, stdout: screen, stderr });
  const type = async (chunk: string) => {
    stdin.write(chunk);
    await Bun.sleep(10);
  };
  return { code, type, stdin, sent, signals, raw, stderr, shown: () => shown };
}

test("a pasted block is one message, sent only on Enter", async () => {
  for (const paste of [`${PASTE_START}a\r\nb\rc\n${PASTE_END}`, "a\r\nb\rc\r"]) {
    const t = terminal();
    await t.type(paste);
    expect(t.sent()).toEqual([]);
    await t.type("\r");
    expect(t.sent()).toEqual([["a\nb\nc"]]);
    await t.type("/exit\r");
    expect(await t.code).toBe(0);
    expect(t.raw).toEqual([true, false]);
    expect(t.shown()).toContain("\x1b[?2004l");
  }
});

test("input during an answer is ignored, and Ctrl-C stops the answer", async () => {
  const t = terminal();
  await t.type("hang\r");
  await t.type("typed\r");
  await t.type(`${PASTE_START}pasted\x03`);
  await t.type(`more\r${PASTE_END}`); // A Ctrl-C inside a paste stops nothing.
  expect(t.stderr.text).not.toContain("Stopped.");
  await t.type("\x03");
  expect(t.stderr.text).toContain("Stopped.");
  expect(t.stderr.text).toContain("ignored");
  await t.type("next\r");
  expect(t.sent()).toEqual([["hang"], ["next"]]);
  await t.type("\x04");
  expect(await t.code).toBe(0);
});

test("Ctrl-C clears typed text, then leaves", async () => {
  const t = terminal();
  await t.type("abc");
  await t.type("\x03");
  await t.type("d\r");
  expect(t.sent()).toEqual([["d"]]);
  await t.type("\x03");
  expect(await t.code).toBe(0);
});

test("a paste marker split across reads is still one paste", () => {
  const whole = `x${PASTE_START}a\rb${PASTE_END}y`;
  for (let cut = 3; cut < whole.length; cut++) {
    const got: string[] = [];
    const reader = new KeyReader({
      busy: () => false,
      key: (key) => got.push(key),
      paste: (text) => got.push(`paste:${text}`),
      ignored: () => got.push("ignored"),
    });
    reader.read(whole.slice(0, cut));
    reader.read(whole.slice(cut));
    expect(got).toEqual(["x", "paste:a\rb", "y"]);
  }
});

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const listeners = () => SIGNALS.map((name) => process.listenerCount(name));

test("SIGTERM and SIGHUP during an answer abort it, restore the terminal and leave", async () => {
  for (const [signal, code] of [["SIGTERM", 143], ["SIGHUP", 129]] as const) {
    const before = listeners();
    const t = terminal();
    await t.type("hang\r");
    process.emit(signal, signal);
    expect(await t.code).toBe(code);
    expect(t.signals[0]!.aborted).toBe(true);
    expect(t.raw).toEqual([true, false]);
    expect(t.shown()).toContain("\x1b[?2004l");
    expect(listeners()).toEqual(before);
  }
});

test("a SIGINT signal stops the answer, then leaves", async () => {
  const t = terminal();
  await t.type("hang\r");
  process.emit("SIGINT", "SIGINT");
  await Bun.sleep(10);
  expect(t.signals[0]!.aborted).toBe(true);
  expect(t.raw).toEqual([true]);
  process.emit("SIGINT", "SIGINT");
  expect(await t.code).toBe(0);
});

test("the end of stdin aborts the answer and leaves", async () => {
  const t = terminal();
  await t.type("hang\r");
  t.stdin.end();
  expect(await t.code).toBe(0);
  expect(t.signals[0]!.aborted).toBe(true);
  expect(t.raw).toEqual([true, false]);
});

test("control characters in pasted text are removed", async () => {
  const t = terminal();
  await t.type(`${PASTE_START}a\x1b[2J\x07\x03\x15\x9bb${PASTE_END}`);
  await t.type("\r");
  expect(t.sent()).toEqual([["a[2Jb"]]);
  await t.type("\x04");
  await t.code;
});

test("Ctrl-Z does not suspend the chat", async () => {
  // Without the filter, readline stops the process; the spy keeps the test runner alive.
  const kill = spyOn(process, "kill").mockImplementation(() => true);
  try {
    const t = terminal();
    await t.type("\x1a");
    expect(kill).not.toHaveBeenCalled();
    await t.type("\x04");
    await t.code;
  } finally {
    kill.mockRestore();
  }
});

test("a paste over the cap is not added to the prompt", async () => {
  const t = terminal();
  await t.type(`${PASTE_START}${"x".repeat(HISTORY_CAP + 1)}${PASTE_END}`);
  await t.type("\r");
  expect(t.stderr.text).toContain("was not added");
  expect(t.sent()).toEqual([]);
  await t.type("\x04");
  await t.code;
});

test("SIGINT ends piped input with 130 and sends no more lines", async () => {
  const before = listeners();
  const { model, sent, signals } = scripted();
  const stdin = new PassThrough();
  const code = mini(model, { stdin, stdout: sink(), stderr: sink() });
  stdin.end("hang\ntwo\n");
  await Bun.sleep(10);
  process.emit("SIGINT", "SIGINT");
  expect(await code).toBe(130);
  expect(signals[0]!.aborted).toBe(true);
  expect(sent()).toEqual([["hang"]]);
  expect(listeners()).toEqual(before);
});

/** A stdout that fails, after the write returns, when it is given `text`. */
function broken(text: string, isTTY = false) {
  const out = Object.assign(new PassThrough(), { isTTY, columns: 80 });
  out.resume();
  const write = out.write.bind(out);
  out.write = ((chunk: string) => {
    if (chunk === text) setImmediate(() => out.emit("error", new Error("EPIPE")));
    return write(chunk);
  }) as typeof out.write;
  return out;
}

test("a failed stdout ends piped input with 1, and no more requests are made", async () => {
  // During an answer, after one, and on the last write.
  for (const [input, failsOn] of [["hang\ntwo\n", "o"], ["one\ntwo\n", "\n"], ["one\n", "\n"]] as const) {
    const { model, requests, signals } = scripted();
    const stdin = new PassThrough();
    const stdout = broken(failsOn);
    stdin.end(input);
    expect(await mini(model, { stdin, stdout, stderr: sink() })).toBe(1);
    expect(requests).toHaveLength(1);
    if (failsOn === "o") expect(signals[0]!.aborted).toBe(true);
    expect(stdout.listenerCount("error")).toBe(0);
  }
});

test("a failed stdout ends the interactive chat with 1, and no more requests are made", async () => {
  // On the terminal, and piped to another command while the prompt is on stderr.
  for (const isTTY of [true, false]) {
    const { model, requests, signals } = scripted();
    const raw: boolean[] = [];
    const stdin = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: (on: boolean) => raw.push(on),
    });
    const stdout = broken("o", isTTY);
    // The prompt goes to stderr when stdout is not a terminal.
    const stderr = Object.assign(new PassThrough(), { isTTY: true, columns: 80 }).resume();
    const code = mini(model, { stdin, stdout, stderr });
    stdin.write("hang\r");
    expect(await code).toBe(1);
    stdin.write("two\r");
    await Bun.sleep(10);
    expect(requests).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(true);
    expect(raw).toEqual([true, false]);
    expect(stdout.listenerCount("error")).toBe(0);
  }
});

test("a paste with no end marker is given up after a wait, so Ctrl-C works again", async () => {
  for (const busy of [false, true]) {
    const got: string[] = [];
    const reader = new KeyReader(
      {
        busy: () => busy,
        key: (key) => got.push(key),
        paste: (text) => got.push(`paste:${text}`),
        ignored: () => got.push("ignored"),
      },
      50,
    );
    reader.read(`${PASTE_START}a${PASTE_END.slice(0, 2)}`);
    // Ctrl-C pressed again and again does not restart the wait.
    for (let press = 0; press < 10; press++) {
      await Bun.sleep(10);
      reader.read("\x03");
    }
    expect(got[0]).toStartWith(busy ? "ignored" : "paste:a");
    expect(got.at(-1)).toBe("\x03");
    reader.close();
  }
});

test("a stdout that fails on the last write, while leaving, still gives 1", async () => {
  const { model } = scripted();
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const stdout = broken("\x1b[?2004l", true);
  const code = mini(model, { stdin, stdout, stderr: sink() });
  stdin.write("\x04");
  expect(await code).toBe(1);
  expect(stdout.listenerCount("error")).toBe(0);
});

test.each([
  ["had saved", [{ user: "one", answer: "ok" }], 1],
  ["had not saved", [], 0],
])("after a stopped turn that the service %s, the next one counts right", async (_, saved, after) => {
  const saves: unknown[] = [];
  const controller = new AbortController();
  const agent: Agent = {
    async *stream(__, { save } = {}) {
      saves.push(save);
      yield { type: "text", text: "ok" };
      // Stopped after the text and before `done` is handled.
      if (saves.length === 1) controller.abort();
      yield { type: "done" };
    },
  };
  const err = sink();
  const chat = new Chat(agent, sink(), err, { session: "s", turns: [], reload: async () => saved });
  expect(await chat.send("one", controller.signal)).toBe("stopped");
  expect(await chat.send("two", new AbortController().signal)).toBe("done");
  expect(saves[1]).toEqual({ session: "s", after });
  expect(chat.history).toHaveLength(after * 2 + 2);
  expect(err.text.includes("had already been saved")).toBe(after === 1);
});
