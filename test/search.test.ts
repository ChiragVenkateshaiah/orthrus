// The list and search tools (ADR 0005), on temporary folders with dummy contents.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { projectFolder } from "../src/server/folder";
import { MAX_FILE, readFile } from "../src/server/read-file";
import { LIST_FILES, listFiles, MAX_LINE, MAX_MATCHES, MAX_NAMES, SEARCH_FILES, searchFiles, type Limits } from "../src/server/search";

let base: string;
let root: string;
const saved = { HOME: process.env.HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };

function put(path: string, content: string | Uint8Array = "NEEDLE\n") {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "orthrus-search-")));
  root = join(base, "home", "project");
  mkdirSync(root, { recursive: true });
  process.env.HOME = join(base, "home");
  process.env.XDG_STATE_HOME = join(base, "home", "state");
});

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(base, { recursive: true, force: true });
});

const list = (path = ".", budget = 100_000, limits?: Limits) =>
  listFiles(root, JSON.stringify({ path }), budget, limits);
const search = (text = "NEEDLE", path = ".", budget = 100_000, limits?: Limits) =>
  searchFiles(root, JSON.stringify({ text, path }), budget, limits);

test("names are listed nearest first, and matches give file and line", async () => {
  put(join(root, "src", "a.ts"), "one\nthe NEEDLE here\n");
  put(join(root, "b.txt"), "no\n");
  expect((await list()).output).toBe("b.txt\nsrc/\nsrc/a.ts");
  expect(await search()).toEqual({
    target: '"NEEDLE" in .',
    ok: true,
    note: "1 matches in 2 files",
    output: "src/a.ts:2: the NEEDLE here",
  });
  expect((await search("NEEDLE", "src/a.ts")).output).toBe("src/a.ts:2: the NEEDLE here");
  expect((await search("needle")).note).toBe("0 matches in 2 files");
});

test("protected files, skipped folders and links do not appear and are not searched", async () => {
  put(join(base, "outside", "secret.txt"), "NEEDLE OUTSIDE\n");
  for (const name of [
    ".env",
    "sub/prod.env",
    "key.pem",
    ".git/config",
    ".ssh/x",
    "node_modules/m/index.js",
    ".config/gcloud/credentials.db",
    ".config/gh/hosts.yml",
    "state/orthrus/service.json",
  ]) {
    put(join(root, name), "NEEDLE SECRET\n");
  }
  process.env.XDG_STATE_HOME = join(root, "state");
  symlinkSync(join(base, "outside"), join(root, "folder-link"));
  symlinkSync(join(base, "outside", "secret.txt"), join(root, "file-link"));
  symlinkSync(".env", join(root, "notes"));
  // The names that the two new folders do not cover stay usable.
  put(join(root, "hosts.yml"));
  put(join(root, "gh", "ok.txt"));
  put(join(root, ".config", "other", "ok.txt"));

  const names = (await list()).output.split("\n");
  expect(names).toEqual([".config/", "gh/", "hosts.yml", "state/", "sub/", ".config/other/", "gh/ok.txt", ".config/other/ok.txt"]);
  const found = await search();
  expect(found.output).not.toMatch(/SECRET|OUTSIDE/);
  expect(found.note).toBe("3 matches in 3 files");
});

test("a start path that is outside or protected is refused, also through a link", async () => {
  put(join(base, "outside", "x"));
  put(join(root, ".git", "config"));
  symlinkSync(join(base, "outside"), join(root, "out"));
  symlinkSync(".git", join(root, "history"));
  for (const path of ["..", join(base, "outside"), "out", ".git", "history", ".config/gh"]) {
    const note = /\.git|history|config/.test(path) ? "refused: protected file" : "refused: outside the project folder";
    for (const call of [list(path), search("NEEDLE", path)]) {
      const result = await call;
      expect([path, result.ok, result.note]).toEqual([path, false, note]);
      expect(result.output).not.toContain(base);
    }
  }
  expect((await list("missing")).note).toBe("not found");
});

test("the two token folders under .config are off for reading and as a project folder", () => {
  const config = join(base, "home", ".config");
  put(join(config, "gh", "hosts.yml"));
  put(join(config, "gcloud", "a.txt"));
  for (const path of ["gh/hosts.yml", "gcloud/a.txt", "GH/hosts.yml"]) {
    expect(readFile(config, JSON.stringify({ path, start_line: 1 }), 100).note).toBe("refused: protected file");
  }
  expect(projectFolder(join(config, "gh"))).toBeUndefined();
  expect(projectFolder(join(config, "gcloud"))).toBeUndefined();
  expect(projectFolder(config)).toBe(config);
});

test("results are limited, and a cut result says so", async () => {
  for (let i = 0; i < MAX_NAMES + 5; i++) put(join(root, "many", `f${i}`));
  const names = await list();
  expect(names.note).toBe(`${MAX_NAMES} names, more names follow`);
  expect(names.output.endsWith("[Not complete: more names follow.]")).toBe(true);
  const matches = await search();
  expect(matches.output.split("\n")).toHaveLength(MAX_MATCHES + 1);
  expect(matches.note).toContain("more matches follow");
  expect((await list(".", 30)).output.length).toBeLessThan(100);
  expect((await search("NEEDLE", ".", 0)).note).toBe("the output limit of this message is reached");
  expect((await list(".", 100_000, { entries: 3 })).note).toContain("stopped at the entry limit");
  expect((await search("NEEDLE", ".", 100_000, { ms: -1 })).note).toContain("stopped at the time limit");
});

test("long lines are cut around the match; large and binary files are counted as not searched", async () => {
  put(join(root, "long"), `${"x".repeat(5000)}NEEDLE${"y".repeat(5000)}\n`);
  put(join(root, "big"), `NEEDLE${"x".repeat(MAX_FILE)}`);
  put(join(root, "binary"), new Uint8Array([78, 0, 1]));
  expect(Bun.spawnSync(["mkfifo", join(root, "pipe")]).exitCode).toBe(0);
  const result = await search();
  expect(result.note).toBe("1 matches in 1 files, 2 files not searched");
  const line = result.output.split("\n")[0]!;
  expect(line).toContain("NEEDLE");
  expect(line.length).toBeLessThan(MAX_LINE + 20);
});

test("an abort ends a walk, and bad arguments are refused", async () => {
  put(join(root, "a"));
  expect((await list(".", 100, { signal: AbortSignal.abort() })).output).toBe("0 names");
  for (let i = 0; i < 20; i++) put(join(root, `n${i}`));
  const controller = new AbortController();
  // Runs between two files of the walk.
  setImmediate(() => controller.abort());
  expect((await search("NEEDLE", ".", 100_000, { signal: controller.signal })).note).not.toContain("21 files");
  for (const args of ["", "{", '{"path":""}', '{"path":".","x":1}']) {
    expect((await listFiles(root, args, 100)).note).toBe("invalid arguments");
  }
  expect((await searchFiles(root, '{"text":"","path":"."}', 100)).note).toBe("invalid arguments");
  expect((await search("x\x1b[2J", ".")).target).toBe('"x[2J" in .');
});

test.skipIf(process.getuid!() === 0)("a folder that cannot be read is reported, not taken as empty", async () => {
  put(join(root, "closed", "a"));
  chmodSync(join(root, "closed"), 0o000);
  try {
    expect((await list()).note).toBe("1 names, 1 folders not read");
    expect((await search()).note).toBe("0 matches in 0 files, 1 folders not read");
    expect((await list("closed")).note).toBe("0 names, 1 folders not read");
  } finally {
    chmodSync(join(root, "closed"), 0o700);
  }
});

test("the schemas are strict, as the API requires", () => {
  expect(LIST_FILES.parameters).toMatchObject({ required: ["path"], additionalProperties: false });
  expect(SEARCH_FILES.parameters).toMatchObject({ required: ["text", "path"], additionalProperties: false });
});
