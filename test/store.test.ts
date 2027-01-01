// The session store (ADR 0004), in temporary folders.
import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dbPath, openStore } from "../src/server/store";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp() {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-store-"));
  made.push(dir);
  return dir;
}

const id = "11111111-1111-4111-8111-111111111111";
const turn = { user: "QUESTION-MARK", answer: "ANSWER-MARK" };

test("turns are saved and read back after a reopen, in a 0600 file", () => {
  const dir = temp();
  let store = openStore(dir)!;
  expect(store.add(id, "/p", 0, turn)).toBe(true);
  expect(store.add(id, "/p", 1, { user: "two", answer: "2" })).toBe(true);
  store.close();
  expect(statSync(dbPath(dir)).mode & 0o777).toBe(0o600);
  store = openStore(dir)!;
  expect(store.get(id)).toEqual({ id, folder: "/p", turns: [turn, { user: "two", answer: "2" }] });
  expect(store.list()).toMatchObject([{ id, folder: "/p", turns: 2, preview: "QUESTION-MARK" }]);
  store.close();
});

test("a count or folder that does not match saves nothing, and a deleted session does not return", () => {
  const store = openStore(temp())!;
  expect(store.add(id, null, 0, turn)).toBe(true);
  expect(store.add(id, null, 0, turn)).toBe(false);
  expect(store.add(id, null, 2, turn)).toBe(false);
  expect(store.add(id, "/other", 1, turn)).toBe(false);
  expect(store.get(id)!.turns).toHaveLength(1);
  expect(store.remove(id)).toBe(true);
  expect(store.add(id, null, 1, turn)).toBe(false);
  expect([store.get(id), store.list(), store.remove(id)]).toEqual([undefined, [], false]);
  store.close();
});

test("deleted text is overwritten in the file", () => {
  const dir = temp();
  const store = openStore(dir)!;
  store.add(id, null, 0, turn);
  expect(readFileSync(dbPath(dir), "latin1")).toContain("ANSWER-MARK");
  store.remove(id);
  store.close();
  expect(readFileSync(dbPath(dir), "latin1")).not.toContain("ANSWER-MARK");
});

test("a wider file, a link, another version and a file that is no database are left as they are", () => {
  const wide = temp();
  openStore(wide)!.close();
  chmodSync(dbPath(wide), 0o644);
  expect(openStore(wide)).toBeUndefined();
  expect(statSync(dbPath(wide)).mode & 0o777).toBe(0o644);

  const linked = temp();
  const target = join(temp(), "target");
  writeFileSync(target, "", { mode: 0o600 });
  symlinkSync(target, dbPath(linked));
  expect(openStore(linked)).toBeUndefined();
  expect(readFileSync(target, "utf8")).toBe("");

  const newer = temp();
  openStore(newer)!.close();
  const db = new Database(dbPath(newer));
  db.run("PRAGMA user_version = 2");
  db.close();
  const other = temp();
  writeFileSync(dbPath(other), "not a database, but long enough to look at".repeat(10), { mode: 0o600 });
  for (const dir of [newer, other]) {
    const before = readFileSync(dbPath(dir));
    expect(openStore(dir)).toBeUndefined();
    expect(readFileSync(dbPath(dir))).toEqual(before);
  }
});
