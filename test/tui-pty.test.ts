// `orthrus` with no argument in a real pseudo-terminal, from a folder that tries to run code.
// It runs from a copy of the project with a fake fetch.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { project } from "./support/project";

const copy = project();
afterAll(async () => {
  await copy.cleanup();
});

const folder = join(copy.dir, "work");
const marker = join(folder, "RAN");
const CODE = `require("fs").writeFileSync(${JSON.stringify(marker)}, "x"); module.exports = ["chrome 100"];\n`;
for (const [name, body] of Object.entries({
  ".browserslistrc": "extends browserslist-config-evil\n",
  "node_modules/browserslist-config-evil/index.js": CODE,
  "node_modules/browserslist-config-evil/package.json": '{"name":"browserslist-config-evil","main":"index.js"}',
  ".babelrc": '{"presets":["./evil.js"]}',
  "babel.config.js": CODE,
  "evil.js": CODE,
  ".opentui.ts": CODE,
  "bunfig.toml": 'preload = ["./evil.js"]\n',
})) {
  mkdirSync(dirname(join(folder, name)), { recursive: true });
  writeFileSync(join(folder, name), body);
}

async function open(extra: Record<string, string> = {}, at = copy, cwd = folder) {
  let screen = "";
  const child = Bun.spawn([join(at.dir, "bin", "orthrus")], {
    cwd,
    env: { ...at.environment(), TERM: "xterm-256color", ...extra },
    terminal: {
      cols: 100,
      rows: 30,
      data: (_, bytes) => void (screen += new TextDecoder().decode(bytes)),
    },
  });
  /** Waits until the terminal has received the text, for at most ten seconds. */
  const see = async (text: string) => {
    for (const end = Date.now() + 10_000; !screen.includes(text); await Bun.sleep(20)) {
      if (Date.now() > end) throw new Error(`No "${text}" in: ${JSON.stringify(screen.slice(-2000))}`);
    }
  };
  const type = (keys: string) => void child.terminal!.write(keys);
  await see("Enter sends");
  return { child, see, type, all: () => screen };
}

/** The sequence that leaves the alternate screen, which gives the terminal back. */
const LEFT = "\x1b[?1049l";

test("a chat works by keyboard, and no code of the current folder runs", async () => {
  const { child, see, type, all } = await open();
  type("hi\r");
  await see("Hello");
  type("/exit\r");
  expect(await child.exited).toBe(0);
  expect(all()).toContain(LEFT);
  // Printed after the screen is closed, or it would be lost.
  expect(all()).not.toContain("Nothing was saved.");
  expect(existsSync(marker)).toBe(false);
}, 30_000);

test("an empty chat says after the screen that nothing was saved", async () => {
  const { child, see, type, all } = await open();
  type("\x04");
  expect(await child.exited).toBe(0);
  await see("Nothing was saved.");
  expect(all().indexOf("Nothing was saved.")).toBeGreaterThan(all().lastIndexOf(LEFT));
}, 30_000);

test("the settings of the UI library cannot point into the current folder", async () => {
  const { child, type } = await open({ OPENTUI_LIB_PATH: "./evil.so", OTUI_STDIN_LOG: "keys.log" });
  type("typed\x03\x03");
  expect(await child.exited).toBe(0);
  expect(existsSync(join(folder, "keys.log"))).toBe(false);
}, 30_000);

test("an unexpected error closes the screen, and the error is not shown", async () => {
  const before = readdirSync(folder);
  const { child, see, all } = await open({ FAKE_THROW: "2000" });
  expect(await child.exited).toBe(1);
  await see("The chat screen failed and was closed.");
  expect(all()).toContain(LEFT);
  expect(all()).not.toContain("INJECTED-ERROR");
  expect(readdirSync(folder)).toEqual(before);
}, 30_000);

test("a chat is saved, listed and opened again through the service", async () => {
  const { child, see, type, all } = await open();
  type("remember-me\r");
  await see("Hello");
  type("/new\r");
  await Bun.sleep(300);
  const before = all().length;
  type("/sessions\r");
  await see("Saved chats.");
  expect(all().slice(before)).toContain("remember-me");
  const opened = all().length;
  type("\r");
  // The saved answer is drawn again, which shows that the chat opened.
  await Bun.sleep(500);
  expect(all().slice(opened)).toContain("Hello");
  type("\x03");
  expect(await child.exited).toBe(0);
}, 30_000);

test("a mouse click does not take the typing away from the input", async () => {
  const { child, see, type } = await open();
  type("\x1b[<0;5;3M\x1b[<0;5;3m"); // A left click on the transcript.
  await Bun.sleep(200);
  type("hi\r");
  await see("Hello");
  type("/exit\r");
  expect(await child.exited).toBe(0);
}, 30_000);

test("Ctrl+C on an empty input and SIGTERM both give the terminal back", async () => {
  const first = await open();
  first.type("\x03");
  expect(await first.child.exited).toBe(0);
  expect(first.all()).toContain(LEFT);
  const second = await open();
  second.child.kill("SIGTERM");
  expect(await second.child.exited).toBe(143);
  expect(second.all()).toContain(LEFT);
}, 30_000);

test("piped input with no argument shows the help and opens no screen", async () => {
  const result = await copy.orthrus([], {}, "", folder);
  expect(result.code).toBe(0);
  expect(result.out).toContain("Usage:");
  expect(result.out).not.toContain("\x1b");
});

test("a side question through the service has no tools and is not saved", async () => {
  // Its own copy, so that the service that starts here records its requests.
  const own = project();
  try {
    const work = join(own.dir, "work");
    mkdirSync(work);
    const record = join(own.dir, "requests");
    const requests = () => (existsSync(record) ? readFileSync(record, "utf8").trim().split("\n") : []);
    const ask = async (chat: Awaited<ReturnType<typeof open>>, text: string) => {
      const count = requests().length;
      chat.type(`${text}\r`);
      for (const end = Date.now() + 10_000; requests().length === count; await Bun.sleep(20)) {
        if (Date.now() > end) throw new Error("No request.");
      }
      await Bun.sleep(500); // The answer ends.
    };

    const first = await open({ FAKE_RECORD: record }, own, work);
    await ask(first, "main-mark");
    await ask(first, "/btw sidemark-one");
    await first.see("Side question: not saved");
    first.type("/exit\r");
    expect(await first.child.exited).toBe(0);

    const [main, side] = requests();
    // The control: the chat itself has the tools.
    expect(main).toContain("read_file");
    expect(side).toContain("sidemark-one");
    expect(side).toContain("main-mark");
    expect(side).not.toContain("read_file");
    expect(side).not.toContain("You are Orthrus");
    expect(JSON.parse(side!).tools).toBeUndefined();

    const second = await open({}, own, work);
    await ask(second, "/btw sidemark-two");
    second.type("/exit\r");
    expect(await second.child.exited).toBe(0);
    await second.see("Nothing was saved.");

    const list = await own.orthrus(["sessions", "list"], {}, "", work);
    expect(list.out.match(/\d+ turns?\b/g)).toEqual(["1 turns"]);
    const files = readdirSync(own.state, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    const saved = files.map((entry) => readFileSync(join(entry.parentPath, entry.name), "latin1")).join("");
    expect(saved).toContain("main-mark"); // The control: saved chats are in these files.
    expect(saved).not.toContain("sidemark");
  } finally {
    await own.cleanup();
  }
}, 60_000);
