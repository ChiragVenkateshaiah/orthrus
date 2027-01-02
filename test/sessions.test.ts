// Saved chats through the commands, in a copy of the project with a temporary home.
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/cli/args";
import { FakeModel } from "../src/model/fake";
import type { ModelEvent } from "../src/model/types";
import { serve } from "../src/server/app";
import { library } from "../src/tui/library";
import { openStore } from "../src/server/store";
import { HELLO } from "./support/helpers";
import { project } from "./support/project";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function copy() {
  const made = project();
  cleanups.push(made.cleanup);
  const work = join(made.dir, "work");
  mkdirSync(work);
  const db = join(made.state, "sessions.db");
  const mini = (args: string[], input: string, cwd = work) => made.orthrus(["mini", ...args], {}, input, cwd);
  const saved = (err: string) => /Saved as session ([0-9a-f-]{36})\./.exec(err)?.[1];
  return { ...made, work, db, mini, saved };
}

test("the chat screen lists and opens only the chats of its own folder", async () => {
  const { dir, work, mini, read, saved } = copy();
  const other = join(dir, "other");
  mkdirSync(other);
  const here = saved((await mini([], "mine\n")).err)!;
  const there = saved((await mini([], "theirs\n", other)).err)!;
  const before = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = join(dir, "state");
  cleanups.push(() => {
    if (before === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = before;
  });
  const chats = library({ service: read() as never, folder: realpathSync(work), agent: undefined as never, side: undefined as never })!;
  expect((await chats.list()).map(({ id, preview }) => [id, preview])).toEqual([[here, "mine"]]);
  expect(await chats.open(there)).toBeUndefined();
  expect((await chats.open(here))!.turns).toEqual([{ user: "mine", answer: "Hello" }]);
});

test("a chat goes on after the service has stopped", async () => {
  const { db, orthrus, mini, saved, work } = copy();
  const first = await mini([], "one\ntwo\n");
  expect(first.code).toBe(0);
  const id = saved(first.err)!;
  expect(statSync(db).mode & 0o777).toBe(0o600);
  expect((await orthrus(["service", "stop"])).code).toBe(0);

  const second = await mini(["--continue"], "three\n");
  expect([second.code, second.out]).toEqual([0, "Hello\n"]);
  expect(second.err).toContain(`Continuing session ${id} (2 turns).`);
  const list = await orthrus(["sessions", "list"], {}, "", work);
  expect(list.out).toContain(`${id}  `);
  expect(list.out).toContain("3 turns");
  expect(list.out).toContain("\n    one\n");
  expect((await mini(["-c", id], "four\n")).err).toContain("(3 turns)");
});

test("a new chat left without a turn says so, and one turn is counted in the singular", async () => {
  const { mini } = copy();
  const empty = await mini([], "/exit\n");
  expect([empty.code, empty.err.includes("Nothing was saved.")]).toEqual([0, true]);
  const first = await mini([], "one\n");
  expect(first.err).not.toContain("Nothing was saved.");
  const again = await mini(["--continue"], "/exit\n");
  expect(again.err).toContain("(1 turn).");
  expect(again.err).not.toContain("Nothing was saved.");
});

test("another folder cannot open it, and delete removes it", async () => {
  const { dir, orthrus, mini, saved } = copy();
  const id = saved((await mini([], "one\n")).err)!;
  const other = join(dir, "other");
  mkdirSync(other);
  const none = await mini(["--continue"], "x\n", other);
  expect([none.code, none.err.includes("no saved chat for this folder")]).toEqual([1, true]);
  const wrong = await mini(["--continue", id], "x\n", other);
  expect([wrong.code, wrong.out]).toEqual([1, ""]);
  expect(wrong.err).toContain("This session belongs to");
  expect((await orthrus(["sessions", "delete", id])).out).toBe(`Deleted session ${id}.\n`);
  expect((await orthrus(["sessions", "delete", id])).code).toBe(1);
  expect((await orthrus(["sessions", "list"])).out).toBe("No saved chats.\n");
});

test("run, failed turns and direct calls are not saved", async () => {
  const { orthrus, mini, work, db } = copy();
  expect((await orthrus(["run", "RUN-MARK"], {}, "", work)).code).toBe(0);
  expect((await orthrus(["service", "stop"])).code).toBe(0);
  expect((await orthrus(["service", "start"], { FAKE_MODE: "401" })).code).toBe(0);
  expect((await mini([], "FAIL-MARK\n")).code).toBe(1);
  expect((await orthrus(["sessions", "list"])).out).toBe("No saved chats.\n");
  expect(readFileSync(db, "latin1")).not.toMatch(/RUN-MARK|FAIL-MARK/);

  expect((await orthrus(["service", "set", "disabled", "true"])).code).toBe(0);
  expect((await orthrus(["service", "stop"])).code).toBe(0);
  const direct = await mini([], "DIRECT-MARK\n");
  expect(direct.err).toContain("This chat is not saved");
  const resume = await mini(["--continue"], "x\n");
  expect([resume.code, resume.out]).toEqual([1, ""]);
  expect(readFileSync(db, "latin1")).not.toContain("DIRECT-MARK");
});

test("stored text is printed on one line without control characters", async () => {
  const { state, orthrus } = copy();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const store = openStore(state)!;
  store.add("11111111-1111-4111-8111-111111111111", "/a\x1b[2J\nb", 0, { user: "x\x07\ny\x1b]0;t", answer: "a" });
  store.close();
  const list = await orthrus(["sessions", "list"]);
  expect(list.code).toBe(0);
  expect(list.out).not.toMatch(/[\x00-\x09\x0b-\x1f]/);
  expect(list.out.trim().split("\n")).toHaveLength(2);
});

test("a database that cannot be used stops the service, and run still answers", async () => {
  const { state, orthrus } = copy();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(state, "sessions.db"), "junk".repeat(100), { mode: 0o600 });
  const start = await orthrus(["service", "start"]);
  expect([start.code, start.err]).toEqual([1, "The session database could not be opened.\n"]);
  const run = await orthrus(["run", "hi"]);
  expect([run.code, run.out]).toEqual([0, "Hello\n"]);
});

test("uninstall says that chats go, and removes them", async () => {
  const { db, state, orthrus, mini } = copy();
  expect((await mini([], "one\n")).code).toBe(0);
  const dry = await orthrus(["uninstall", "--dry-run"]);
  expect(dry.out).toContain("This deletes your saved chats");
  expect(existsSync(db)).toBe(true);
  expect((await orthrus(["uninstall", "--force"])).code).toBe(0);
  expect(existsSync(state)).toBe(false);
});

test("the service saves only a matching turn, and no file content", async () => {
  const { dir, state, work } = copy();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(work, "notes.txt"), "FILE-CONTENT-MARK\n");
  const store = openStore(state)!;
  const call: ModelEvent = {
    type: "calls",
    raw: [{ encrypted_content: "RAW-MARK" }],
    calls: [{ id: "c", name: "read_file", arguments: '{"path":"notes.txt","start_line":1}' }],
  };
  const model = new FakeModel([
    [{ type: "text", text: "BEFORE" }, call],
    [{ type: "text", text: "FINAL" }, { type: "done" }],
  ]);
  const service = serve(model, () => {}, store);
  cleanups.push(async () => {
    await service.stop();
    store.close();
  });
  const id = "22222222-2222-4222-8222-222222222222";
  const request = (path: string, init: RequestInit = {}, token = service.token) =>
    fetch(service.url + path, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });
  const post = (after: number) =>
    request("/stream", {
      method: "POST",
      body: JSON.stringify({ messages: HELLO, folder: work, save: { session: id, after } }),
    });
  expect((await post(1)).status).toBe(409);
  expect(model.requests).toHaveLength(0);
  expect(await (await post(0)).text()).toContain('{"type":"done"}');
  expect((await post(0)).status).toBe(409);
  expect(store.get(id)!.turns).toEqual([{ user: "hi", answer: "FINAL" }]);
  const bytes = readFileSync(join(state, "sessions.db"), "latin1");
  expect(bytes).not.toMatch(new RegExp(`FILE-CONTENT-MARK|RAW-MARK|BEFORE|${service.token}`));

  for (const path of ["/sessions", `/sessions/${id}`]) {
    expect((await request(path, {}, "0".repeat(64))).status).toBe(401);
    expect((await request(path, { headers: { origin: "x" } })).status).toBe(403);
  }
  expect((await request(`/sessions/${id}`, { method: "DELETE" }, "0".repeat(64))).status).toBe(401);
  expect((await request("/sessions/nope")).status).toBe(400);
  expect((await request("/sessions/33333333-3333-4333-8333-333333333333")).status).toBe(404);
  expect(readdirSync(dir)).not.toContain("sessions.db");
});

test("a turn that cannot be saved is not reported as done", async () => {
  const { state } = copy();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const store = openStore(state)!;
  store.add = () => {
    throw new Error("disk full");
  };
  const service = serve(new FakeModel([{ type: "done", usage: { inputTokens: 1, outputTokens: 2 } }]), () => {}, store);
  cleanups.push(async () => {
    await service.stop();
    store.close();
  });
  const response = await fetch(`${service.url}/stream`, {
    method: "POST",
    headers: { authorization: `Bearer ${service.token}` },
    body: JSON.stringify({ messages: HELLO, save: { session: "44444444-4444-4444-8444-444444444444", after: 0 } }),
  });
  expect(await response.text()).toBe('{"type":"error","message":"The answer was not saved.","usage":{"inputTokens":1,"outputTokens":2}}\n');
});

test("the session commands take only these forms, and repeat no argument", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  expect(parse(["mini", "--continue"])).toEqual({ name: "mini", resume: { id: undefined } });
  expect(parse(["mini", "-c", id])).toEqual({ name: "mini", resume: { id } });
  expect(parse(["sessions", "delete", id])).toEqual({ name: "sessions", action: "delete", id });
  expect(parse(["run", "-c", "x"])).toEqual({ name: "error", message: "Unknown option." });
  for (const args of [["mini", "-c", "sk-secret"], ["sessions", "delete", "sk-secret"], ["sessions", "delete"], ["sessions"]]) {
    const result = parse(args);
    expect(result.name).toBe("error");
    expect(JSON.stringify(result)).not.toContain("sk-secret");
  }
});
