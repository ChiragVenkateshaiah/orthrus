// The chat screen on a test renderer, with a scripted model. No key, no network, no terminal.
import "../src/tui/compile";
import { afterAll, afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Chat } from "../src/cli/chat";
import { LocalAgent } from "../src/server/agent";
import type { Message, ModelClient } from "../src/model/types";

// SolidJS must be loaded after compile.ts, or it does not update the screen.
const { createComponent, testRender } = await import("@opentui/solid");
const { transcript } = await import("../src/tui/transcript");
const { App } = await import("../src/tui/app");

const DONE = { type: "done", usage: { inputTokens: 3, outputTokens: 2 } } as const;

// The UI library must not see the real home or state folder.
const home = mkdtempSync(join(tmpdir(), "orthrus-tui-"));
const saved = { HOME: process.env.HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
process.env.HOME = home;
process.env.XDG_STATE_HOME = join(home, "state");
afterAll(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(home, { recursive: true, force: true });
});

let close = () => {};
afterEach(() => close());

/** Answers "Hello", except "hang", which stays open until it is aborted. */
async function open() {
  const sent: string[] = [];
  const model: ModelClient = {
    async *stream(messages, { signal } = {}) {
      const { content } = messages.at(-1) as Message;
      sent.push(content);
      yield { type: "text", text: "Hel\x1b[2J" };
      if (content === "hang") {
        await new Promise((resolve) => signal!.addEventListener("abort", resolve));
        return;
      }
      yield { type: "text", text: "lo" };
      yield DONE;
    },
  };
  const shown = transcript();
  const chat = new Chat(new LocalAgent(model), { write: shown.answer }, { write: shown.note });
  let left = 0;
  const root = () => createComponent(App, { chat, transcript: shown, header: "HEADER-LINE", leave: () => void left++ });
  const screen = await testRender(
    root as never,
    { width: 80, height: 30, exitOnCtrlC: false, kittyKeyboard: true },
  );
  close = () => screen.renderer.destroy();
  /** Draws until the screen passes, for at most three seconds. */
  const until = async (pass: (value: string) => boolean) => {
    for (const end = Date.now() + 3000; ; await Bun.sleep(10)) {
      await screen.renderOnce();
      const value = screen.captureCharFrame();
      if (pass(value)) return value;
      if (Date.now() > end) throw new Error(`The screen did not change:\n${value}`);
    }
  };
  const frame = (text: string) => until((value) => value.includes(text));
  const send = async (text: string) => {
    await screen.mockInput.typeText(text);
    screen.mockInput.pressEnter();
  };
  await frame("HEADER-LINE");
  return { screen, sent, chat, until, frame, send, left: () => left };
}

test("a message is sent, and the answer and the token use are shown", async () => {
  const { send, frame, sent, chat } = await open();
  await send("hi there");
  const value = await frame("tokens: 3 in, 2 out");
  expect(value).toContain("> hi there");
  expect(value).toContain("Hel[2Jlo");
  expect(sent).toEqual(["hi there"]);
  expect(chat.history).toHaveLength(2);
});

test("Esc stops the answer, and nothing else is sent while it runs", async () => {
  const { screen, send, frame, sent } = await open();
  await send("hang");
  await frame("Esc stops");
  await send("second");
  screen.mockInput.pressEscape();
  const value = await frame("Stopped.");
  expect(value).toContain("second"); // Still in the input.
  expect(sent).toEqual(["hang"]);
});

test("Ctrl+C stops, then clears, then leaves", async () => {
  const { screen, send, frame, until, left } = await open();
  await send("hang");
  await frame("Esc stops");
  screen.mockInput.pressCtrlC();
  await frame("Stopped.");
  await screen.mockInput.typeText("draft-text");
  await frame("draft-text");
  screen.mockInput.pressCtrlC();
  await until((value) => !value.includes("draft-text"));
  expect(left()).toBe(0);
  screen.mockInput.pressCtrlC();
  expect(left()).toBe(1);
});

test("a paste with several lines is one message", async () => {
  const { screen, frame, sent } = await open();
  await screen.mockInput.pasteBracketedText("one\ntwo\x07\nthree");
  await frame("three");
  expect(sent).toEqual([]);
  screen.mockInput.pressEnter();
  await frame("tokens:");
  expect(sent).toEqual(["one\ntwo\nthree"]);
});

test("Ctrl+J makes a new line", async () => {
  const { screen, frame, sent } = await open();
  await screen.mockInput.typeText("one");
  screen.mockInput.pressKey("j", { ctrl: true });
  await screen.mockInput.typeText("two");
  await frame("two");
  screen.mockInput.pressEnter();
  await frame("tokens:");
  expect(sent).toEqual(["one\ntwo"]);
});

test("commands are handled here, and an unknown one is not repeated", async () => {
  const { send, frame, sent, left } = await open();
  await send("/help");
  await frame("Alt+Enter");
  await send("/sk-secret-word");
  const value = await frame("Unknown command.");
  expect(value).not.toContain("secret-word");
  await send("/exit");
  expect([left(), sent]).toEqual([1, []]);
});
