// The chat screen on a test renderer, with a scripted model. No key, no network, no terminal.
import "../src/tui/compile";
import { afterAll, afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Library } from "../src/tui/library";
import { LocalAgent } from "../src/server/agent";
import type { Message, ModelClient } from "../src/model/types";

// SolidJS must be loaded after compile.ts, or it does not update the screen.
const { createComponent, testRender } = await import("@opentui/solid");
const { transcript } = await import("../src/tui/transcript");
const { App } = await import("../src/tui/app");
const { chats } = await import("../src/tui/chats");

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

/** Saved chats in memory. */
function memory() {
  const saved = new Map([
    ["id-1", "first question"],
    ["id-2", "second question"],
  ]);
  let made = 0;
  const library: Library = {
    fresh: () => ({ session: `new-${made++}`, turns: [] }),
    list: async () => [...saved].map(([id, preview]) => ({ id, preview, turns: 1, when: "2027-01-02 10:00" })),
    open: async (id) =>
      saved.has(id) ? { session: id, turns: [{ user: saved.get(id)!, answer: `answer to ${id}` }] } : undefined,
    remove: async (id) => void saved.delete(id),
  };
  return { saved, library };
}

/**
 * Answers "Hello", except "hang", which stays open until it is aborted, and "fail". A side question
 * never gets the folder.
 */
async function open(library?: Library, folder?: string) {
  const requests: { messages: Message[]; tools: unknown }[] = [];
  const histories: string[][] = [];
  const sent: string[] = [];
  const model: ModelClient = {
    async *stream(messages, { signal, tools } = {}) {
      requests.push({ messages: [...(messages as Message[])], tools });
      const { content } = messages.at(-1) as Message;
      sent.push(content);
      histories.push((messages as Message[]).map((message) => message.content));
      yield { type: "text", text: "Hel\x1b[2J" };
      if (content === "hang") {
        await new Promise((resolve) => signal!.addEventListener("abort", resolve));
        return;
      }
      if (content === "fail") {
        yield { type: "error", message: "MODEL-FAILED" };
        return;
      }
      yield { type: "text", text: "lo" };
      yield DONE;
    },
  };
  const shown = transcript();
  const chat = chats(new LocalAgent(model, folder), { write: shown.answer }, { write: shown.note }, shown, library);
  let left = 0;
  const root = () => createComponent(App, { chats: chat, side: new LocalAgent(model), transcript: shown, header: "HEADER-LINE", leave: () => void left++ });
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
  return { screen, sent, requests, histories, chat, until, frame, send, left: () => left };
}

test("a message is sent, and the answer and the token use are shown", async () => {
  const { send, frame, sent, chat } = await open();
  await send("hi there");
  const value = await frame("tokens: 3 in, 2 out");
  expect(value).toContain("> hi there");
  expect(value).toContain("Hel[2Jlo");
  expect(sent).toEqual(["hi there"]);
  expect(chat.current.history).toHaveLength(2);
});

test("Esc stops the answer, and nothing else is sent while it runs", async () => {
  const { screen, send, frame, sent } = await open();
  await send("hang");
  await frame("Esc stops");
  await send("second");
  screen.mockInput.pressKey("p", { ctrl: true }); // No menu opens while an answer runs.
  await screen.renderOnce();
  expect(screen.captureCharFrame()).not.toContain("Commands.");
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

test("/new forgets the earlier turns and clears the screen", async () => {
  const { send, frame, until, histories } = await open();
  await send("one");
  await frame("tokens:");
  await send("/new");
  await until((value) => !value.includes("> one"));
  await send("two");
  await frame("tokens:");
  expect(histories.at(-1)).toEqual(["two"]);
});

test("/sessions opens a saved chat, and the next message continues it", async () => {
  const { screen, send, frame, histories } = await open(memory().library);
  await send("/sessions");
  await frame("second question");
  screen.mockInput.pressArrow("down");
  screen.mockInput.pressEnter();
  await frame("answer to id-2");
  expect(histories).toEqual([]); // The Enter of the list sends nothing.
  await send("more");
  await frame("tokens:");
  expect(histories).toEqual([["second question", "answer to id-2", "more"]]);
});

test("a held Delete key deletes nothing; y deletes the row that was asked about", async () => {
  const { saved, library } = memory();
  const { screen, send, frame, until, sent } = await open(library);
  await send("/sessions");
  await frame("first question");
  for (let i = 0; i < 20; i++) screen.mockInput.pressKey("DELETE");
  await frame("Press y");
  for (let i = 0; i < 20; i++) screen.mockInput.pressKey("d", { ctrl: true });
  screen.mockInput.pressArrow("down");
  await frame("Saved chats.");
  await screen.mockInput.typeText("y"); // Nothing is asked about any more.
  expect(saved.size).toBe(2);
  screen.mockInput.pressKey("DELETE");
  await frame("Press y");
  await screen.mockInput.typeText("y");
  await until((value) => !value.includes("second question"));
  expect([...saved.keys()]).toEqual(["id-1"]);
  screen.mockInput.pressEscape();
  await frame("Enter sends.");
  expect(sent).toEqual([]);
});

test("deleting the chat on the screen starts a new one", async () => {
  const { screen, send, frame, until, histories } = await open(memory().library);
  await send("/sessions");
  await frame("first question");
  screen.mockInput.pressEnter();
  await frame("answer to id-1");
  await send("/sessions");
  await frame("Saved chats.");
  screen.mockInput.pressKey("DELETE");
  await screen.mockInput.typeText("y");
  await until((value) => !value.includes("answer to id-1"));
  screen.mockInput.pressEscape();
  await send("next");
  await frame("tokens:");
  expect(histories.at(-1)).toEqual(["next"]);
});

test("Esc during a slow delete keeps the list closed; a failed reload is said as it is", async () => {
  const { saved, library } = memory();
  const slow = { ...library, remove: async (id: string) => (await Bun.sleep(100), void saved.delete(id)) };
  const first = await open(slow);
  await first.send("/sessions");
  await first.frame("first question");
  first.screen.mockInput.pressKey("DELETE");
  await first.screen.mockInput.typeText("y");
  first.screen.mockInput.pressEscape();
  await Bun.sleep(300);
  expect(await first.frame("Enter sends.")).not.toContain("Saved chats.");
  close();
  let lists = 0;
  const other = memory().library;
  const second = await open({ ...other, list: () => (lists++ ? Promise.reject(new Error("x")) : other.list()) });
  await second.send("/sessions");
  await second.frame("first question");
  second.screen.mockInput.pressKey("DELETE");
  await second.screen.mockInput.typeText("y");
  await second.frame("The chat was deleted, but the list");
});

test("a paste does not reach the input while a list is open", async () => {
  const { screen, frame } = await open();
  screen.mockInput.pressKey("p", { ctrl: true });
  await frame("Commands.");
  await screen.mockInput.pasteBracketedText("pasted-text");
  screen.mockInput.pressEscape();
  expect(await frame("Enter sends.")).not.toContain("pasted-text");
});

test("Ctrl+P runs a command from the menu, and typing does not reach the input", async () => {
  const { screen, frame, until, left } = await open();
  screen.mockInput.pressKey("p", { ctrl: true });
  await frame("Commands.");
  await screen.mockInput.typeText("zzz");
  for (let i = 0; i < 3; i++) screen.mockInput.pressArrow("down");
  screen.mockInput.pressEnter();
  await until(() => left() === 1);
  expect(await frame("Enter sends.")).not.toContain("zzz");
});

test("a failed list, and a chat that is not saved, are said in our words", async () => {
  const broken = { ...memory().library, list: () => Promise.reject(new Error("SECRET-DETAIL")) };
  const first = await open(broken);
  await first.send("/sessions");
  expect(await first.frame("could not do that.")).not.toContain("SECRET-DETAIL");
  close();
  const second = await open();
  await second.send("/sessions");
  await second.frame("there is no list.");
});

const NOTE = "Side question: not saved, and not part of the chat.";
const roles = (messages: Message[]) => messages.map(({ role, content }) => [role, content]);

test("/btw sends the history without tools, and keeps nothing of it", async () => {
  const { send, frame, until, requests, chat } = await open(undefined, home);
  await send("one");
  await frame("tokens:");
  // The control: the chat itself has the folder.
  expect(requests[0]!.tools).toBeDefined();
  expect(requests[0]!.messages[0]!.role).toBe("system");
  const history = [...chat.current.history];

  await send("/btw  side one");
  const value = await until((text) => text.split("tokens: 3 in, 2 out").length === 3);
  expect(value).toContain("> /btw  side one");
  expect(value.indexOf(NOTE)).toBeGreaterThan(value.indexOf("> /btw"));
  expect(value.lastIndexOf("Hel[2Jlo")).toBeGreaterThan(value.indexOf(NOTE));
  expect(requests[1]!.tools).toBeUndefined();
  expect(roles(requests[1]!.messages)).toEqual([...roles(history), ["user", "side one"]]);
  expect(chat.current.history).toEqual(history);

  await send("two");
  await until((text) => text.split("tokens: 3 in, 2 out").length === 4);
  expect(roles(requests[2]!.messages.slice(1))).toEqual([...roles(history), ["user", "two"]]);
});

test("Esc and Ctrl+C stop a side answer, and nothing else is sent while it runs", async () => {
  const { screen, send, frame, sent, chat } = await open();
  await send("/btw hang");
  await frame("Esc stops");
  await send("typed-meanwhile");
  screen.mockInput.pressEscape();
  expect(await frame("Stopped.")).toContain("typed-meanwhile");
  screen.mockInput.pressCtrlC(); // Clears the input.
  await send("/btw hang");
  await frame("Esc stops");
  screen.mockInput.pressCtrlC();
  await frame("Enter sends.");
  expect(sent).toEqual(["hang", "hang"]);
  expect(chat.current.history).toEqual([]);
});

test("/btw during an answer is not sent and stays in the input", async () => {
  const { screen, send, frame, sent } = await open();
  await send("hang");
  await frame("Esc stops");
  await send("/btw later");
  screen.mockInput.pressEscape();
  expect(await frame("Stopped.")).toContain("/btw later");
  expect(sent).toEqual(["hang"]);
});

test("an empty /btw sends nothing, and /btwx is unknown and not repeated", async () => {
  const { screen, send, frame, sent } = await open();
  await send("/btw");
  await frame("Type /btw <question>.");
  await send("/new");
  await send("/btw    ");
  await frame("Type /btw <question>.");
  await send("/btwx-secret");
  expect(await frame("Unknown command.")).not.toContain("btwx-secret");
  screen.mockInput.pressKey("p", { ctrl: true });
  expect(await frame("Commands.")).not.toContain("Side question");
  expect(sent).toEqual([]);
});

test("a side question that fails leaves the history as it was", async () => {
  const { send, frame, chat } = await open();
  await send("one");
  await frame("tokens:");
  const history = [...chat.current.history];
  await send("/btw fail");
  await frame("MODEL-FAILED");
  expect(chat.current.history).toEqual(history);
});
