// `orthrus debug paths`. The command runs with a temporary home and state folder.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { parse } from "../src/cli/args";
import { ROOT } from "./support/helpers";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function orthrus(args: string[], env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-paths-"));
  made.push(dir);
  const child = Bun.spawn([join(ROOT, "bin", "orthrus"), "debug", "paths", ...args], {
    cwd: dir,
    env: { PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter), HOME: dir, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { dir, out, err, code };
}

test("all paths with their names", async () => {
  const { dir, out, code } = await orthrus([]);
  expect(code).toBe(0);
  const state = join(dir, ".local", "state", "orthrus");
  expect(out).toBe(
    `home   ${dir}\nroot   ${ROOT}\nenv    ${join(ROOT, ".env")}\nstate  ${state}\ndb     ${join(state, "sessions.db")}\n`,
  );
});

test("one path alone, and an absolute XDG_STATE_HOME wins", async () => {
  expect((await orthrus(["root"])).out).toBe(`${ROOT}\n`);
  expect((await orthrus(["state"], { XDG_STATE_HOME: "/var/x" })).out).toBe("/var/x/orthrus\n");
});

test("a relative home gives no path, never one in the current folder", async () => {
  const one = await orthrus(["state"], { HOME: "relative" });
  expect([one.code, one.out]).toEqual([1, ""]);
  expect((await orthrus([], { HOME: "relative" })).out).toContain("state  (none)");
});

test("an unknown name or an extra word is refused and not repeated", () => {
  for (const args of [["debug"], ["debug", "nope"], ["debug", "paths", "sk-secret"], ["debug", "paths", "env", "x"]]) {
    expect(parse(args)).toEqual({ name: "error", message: "debug takes paths [home|root|env|state|db]." });
  }
});
