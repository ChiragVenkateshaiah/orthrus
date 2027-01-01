// The read tool and its limits (ADR 0003), on temporary folders with dummy contents.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { projectFolder } from "../src/server/folder";
import { MAX_FILE, MAX_READ, READ_FILE, readFile } from "../src/server/read-file";

let base: string;
let root: string;
const saved = { HOME: process.env.HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };

function put(path: string, content: string | Uint8Array = "dummy") {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "orthrus-read-")));
  root = join(base, "home", "project");
  mkdirSync(root, { recursive: true });
  process.env.HOME = join(base, "home");
  process.env.XDG_STATE_HOME = join(base, "home", "state");
  put(join(base, "outside.txt"), "OUTSIDE");
  put(join(base, "home", "project-evil", "x.txt"), "OUTSIDE");
  put(join(root, "a.txt"), "one\ntwo\nthree\n");
});

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(base, { recursive: true, force: true });
});

const read = (path: string, start = 1, budget = 100_000) =>
  readFile(root, JSON.stringify({ path, start_line: start }), budget);

test("a file in the folder is read, also by its absolute path and through a link inside", () => {
  expect(read("a.txt")).toEqual({
    target: "a.txt",
    ok: true,
    note: "lines 1 to 3 of 3",
    output: "one\ntwo\nthree\n",
  });
  expect(read(join(root, "a.txt")).ok).toBe(true);
  symlinkSync("a.txt", join(root, "link.txt"));
  expect(read("link.txt").output).toBe("one\ntwo\nthree\n");
});

test("paths and symbolic links that leave the folder are refused", () => {
  symlinkSync(join(base, "outside.txt"), join(root, "file-link"));
  symlinkSync(base, join(root, "folder-link"));
  for (const path of [
    "../../outside.txt",
    "sub/../../../outside.txt",
    join(base, "outside.txt"),
    "../project-evil/x.txt",
    "file-link",
    "folder-link/outside.txt",
    "/etc/hostname",
  ]) {
    const result = read(path);
    expect([path, result.ok, result.note]).toEqual([path, false, "refused: outside the project folder"]);
    expect(result.output).not.toContain("OUTSIDE");
  }
});

test("files that hold secrets are never read, also through a link", () => {
  const names = [
    ".env",
    ".ENV",
    "sub/.env.local",
    "prod.env",
    ".envrc",
    ".git/config",
    ".ssh/known",
    "a.pem",
    "b.KEY",
    "id_ed25519.pub",
    ".npmrc",
    "credentials.json",
    "x.tfstate",
    "x.tfstate.backup",
    "y.tfvars",
  ];
  for (const name of names) put(join(root, name), "SECRET");
  symlinkSync(".env", join(root, "notes.txt"));
  symlinkSync(".git", join(root, "history"));
  // A protected name that leads to a harmless file.
  mkdirSync(join(root, "cfg"));
  symlinkSync("../a.txt", join(root, "cfg", ".env"));
  for (const path of [...names, "notes.txt", "history/config", "cfg/.env"]) {
    const result = read(path);
    expect([path, result.ok, result.note]).toEqual([path, false, "refused: protected file"]);
  }
  put(join(root, ".env.example"), "KEY=");
  expect(read(".env.example").ok).toBe(true);
});

test("the state folder is never read, also when it is inside the project", () => {
  process.env.XDG_STATE_HOME = join(root, "state");
  put(join(root, "state", "orthrus", "service.json"), "SECRET");
  symlinkSync("state/orthrus", join(root, "inner"));
  for (const path of ["state/orthrus/service.json", "inner/service.json"]) {
    expect(read(path).note).toBe("refused: protected file");
  }
});

test("only regular UTF-8 text of a limited size is read, and a pipe does not hang", () => {
  put(join(root, "big"), "x".repeat(MAX_FILE + 1));
  put(join(root, "binary"), new Uint8Array([97, 0, 98]));
  put(join(root, "latin"), new Uint8Array([0xff, 0xfe]));
  mkdirSync(join(root, "folder"));
  expect(Bun.spawnSync(["mkfifo", join(root, "pipe")]).exitCode).toBe(0);
  for (const [path, note] of [
    ["big", "too large"],
    ["binary", "not text"],
    ["latin", "not text"],
    ["folder", "not a regular file"],
    ["pipe", "not a regular file"],
    ["missing", "not found"],
  ] as const) {
    expect([path, read(path).note]).toEqual([path, note]);
  }
});

test("long files are read in pages, within the limit and the budget", () => {
  put(join(root, "long"), "abcdefghi\n".repeat(3000));
  const first = read("long");
  expect(first.note).toBe("lines 1 to 2000 of 3000");
  expect(first.output.endsWith("[More text follows. Use start_line 2001.]")).toBe(true);
  expect(read("long", 2001).note).toBe("lines 2001 to 3000 of 3000");
  expect(read("long", 3001).note).toBe("start_line is after the end");
  expect(read("long", 1, 25).note).toBe("lines 1 to 2 of 3000");
  expect(read("long", 1, 0).note).toBe("the output limit of this message is reached");
  put(join(root, "line"), `${"y".repeat(MAX_READ * 2)}\nlast\n`);
  const cut = read("line");
  expect(cut.note).toBe("lines 1 to 1 of 2, cut");
  expect(cut.output.length).toBeLessThan(MAX_READ + 100);
  expect(read("line", 2).output).toBe("last\n");
  put(join(root, "empty"), "");
  expect(read("empty").note).toBe("empty file");
});

test("bad arguments are refused, notes never name the folder, and control characters go", () => {
  for (const args of ["", "{", "null", '{"path":"a.txt"}', '{"path":"a.txt","start_line":0}', '{"path":"a.txt","start_line":1,"x":1}']) {
    expect(readFile(root, args, 100).note).toBe("invalid arguments");
  }
  expect(read("a\0.txt").note).toBe("invalid arguments");
  const odd = read("no\x1b[2J\nsuch");
  expect(odd.target).toBe("no[2J such");
  for (const path of ["missing", "../x", ".env"]) expect(read(path).output).not.toContain(base);
});

test("the user is shown the file that was read, whole and without hidden characters", () => {
  put(join(root, "config.json"), "x");
  symlinkSync("config.json", join(root, "notes.txt"));
  expect(read("notes.txt").target).toBe("config.json");
  expect(read(`${"./".repeat(150)}config.json`).target).toBe("config.json");
  expect(read("a\u202etxt.\u200bx").target).toBe("atxt.x");
  const long = read(`${"d/".repeat(150)}end.txt`).target;
  expect([long.startsWith("..."), long.endsWith("end.txt")]).toEqual([true, true]);
});

test("a cut does not split a character in two", () => {
  put(join(root, "emoji"), `a${"\u{1f600}".repeat(MAX_READ)}\n`);
  expect(read("emoji").output.isWellFormed()).toBe(true);
});

test("the tool's schema is strict, as the API requires", () => {
  expect(READ_FILE.parameters).toMatchObject({
    type: "object",
    required: ["path", "start_line"],
    additionalProperties: false,
  });
  expect(READ_FILE.parameters).not.toHaveProperty("$schema");
});

test("tools are off in the home folder, above it, in protected folders and on bad paths", () => {
  expect(projectFolder(root)).toBe(root);
  mkdirSync(join(root, ".git"));
  symlinkSync(join(base, "home"), join(base, "to-home"));
  for (const path of [join(base, "home"), base, "/", join(base, "to-home"), join(root, ".git"), join(root, "a.txt"), join(base, "none"), "project"]) {
    expect([path, projectFolder(path)]).toEqual([path, undefined]);
  }
});
