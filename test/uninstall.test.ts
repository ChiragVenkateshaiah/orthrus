// `orthrus uninstall`, run in a copy of the project with a temporary home that has its own links.
import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/cli/args";
import { project } from "./support/project";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The links as `bun link` makes them, in the temporary home. */
function installed() {
  const copy = project();
  cleanups.push(copy.cleanup);
  const bin = join(copy.dir, ".bun", "bin");
  const modules = join(copy.dir, ".bun", "install", "global", "node_modules");
  mkdirSync(bin, { recursive: true });
  mkdirSync(modules, { recursive: true });
  symlinkSync(copy.dir, join(modules, "orthrus"));
  symlinkSync("../install/global/node_modules/orthrus/bin/orthrus", join(bin, "orthrus"));
  const links = [join(bin, "orthrus"), join(modules, "orthrus")];
  const present = () => links.map((link) => lstatSync(link, { throwIfNoEntry: false }) !== undefined);
  return { ...copy, links, present };
}

const kept = (dir: string) => [".env", "bin/orthrus", "src/cli/main.ts"].every((name) => existsSync(join(dir, name)));

test("--dry-run changes nothing, also with a running service", async () => {
  const { state, file, orthrus, present } = installed();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const result = await orthrus(["uninstall", "--dry-run", "--force"]);
  expect(result.code).toBe(0);
  expect(result.out).toContain("the running background service");
  expect(result.out).toContain(file);
  expect(result.out).toContain("Dry run: nothing was changed.");
  expect(present()).toEqual([true, true]);
  expect(existsSync(state)).toBe(true);
  expect((await orthrus(["service", "status"])).code).toBe(0);
});

test("without a terminal and without --force, nothing is changed", async () => {
  const { orthrus, present } = installed();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const result = await orthrus(["uninstall"], {}, "y\n");
  expect([result.code, result.err.includes("Add --force")]).toEqual([1, true]);
  expect(present()).toEqual([true, true]);
  expect((await orthrus(["service", "status"])).code).toBe(0);
});

test("--force stops the service, removes its files and the links, and keeps the folder", async () => {
  const { dir, state, read, orthrus, present } = installed();
  expect((await orthrus(["service", "set", "disabled", "true"])).code).toBe(0);
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const { pid, token } = read();
  const result = await orthrus(["uninstall", "-f"]);
  expect(result.code).toBe(0);
  expect(result.out).toContain("Stopped.");
  expect(result.out).toContain(`rm -rf '${dir}'`);
  expect(result.out + result.err).not.toContain(token);
  expect(result.out + result.err).not.toContain("dummy-from-file");
  expect(present()).toEqual([false, false]);
  expect(existsSync(state)).toBe(false);
  expect(kept(dir)).toBe(true);
  expect(() => process.kill(pid, 0)).toThrow();
});

test("links that lead elsewhere and files that are not the service's are left", async () => {
  const { dir, state, orthrus, links } = installed();
  const other = join(dir, "other");
  mkdirSync(join(other, "bin"), { recursive: true });
  writeFileSync(join(other, "bin", "orthrus"), "x");
  rmSync(links[0]!);
  rmSync(links[1]!);
  symlinkSync(other, links[1]!);
  writeFileSync(links[0]!, "a file of the user");
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(state, "notes.txt"), "mine");
  const result = await orthrus(["uninstall", "--force"]);
  expect(result.code).toBe(0);
  expect(result.out).toContain("No command link to this Orthrus folder was found.");
  expect(result.out).toContain("which holds other files");
  expect(existsSync(links[0]!)).toBe(true);
  expect(lstatSync(links[1]!).isSymbolicLink()).toBe(true);
  expect(existsSync(join(state, "notes.txt"))).toBe(true);
});

test("a service that cannot be stopped leaves everything", async () => {
  const { file, read, orthrus, present } = installed();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const { pid } = read();
  rmSync(file);
  try {
    const result = await orthrus(["uninstall", "--force"]);
    expect(result.code).toBe(1);
    expect(result.err).toContain("still holds the service lock");
    expect(present()).toEqual([true, true]);
  } finally {
    process.kill(pid, "SIGKILL"); // The service this test started.
  }
});

test("a state folder open to others is left alone", async () => {
  const { state, orthrus, present } = installed();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(state, "service.json"), "{}");
  chmodSync(state, 0o755);
  const result = await orthrus(["uninstall", "--force"]);
  expect(result.code).toBe(0);
  expect(result.out).toContain("Left alone");
  expect(existsSync(join(state, "service.json"))).toBe(true);
  expect(present()).toEqual([false, false]);
});

test.each([
  ["n\r", 1],
  ["\r", 1],
  ["\x03", 1],
  ["\x04", 1],
  ["y\r", 0],
])("in a terminal, the answer %j exits %i", async (answer, code) => {
  const { dir, environment, present } = installed();
  let screen = "";
  const asked = Promise.withResolvers<void>();
  const child = Bun.spawn([join(dir, "bin", "orthrus"), "uninstall"], {
    cwd: dir,
    env: environment(),
    terminal: {
      data(_, data) {
        screen += new TextDecoder().decode(data);
        if (screen.includes("[y/N]")) asked.resolve();
      },
    },
  });
  await asked.promise;
  child.terminal!.write(answer);
  expect(await child.exited).toBe(code);
  child.terminal!.close();
  expect(present()).toEqual(code ? [true, true] : [false, false]);
}, 15_000);

test("what changes while the question is open is looked at again", async () => {
  const { dir, environment, orthrus, links, state } = installed();
  let screen = "";
  const asked = Promise.withResolvers<void>();
  const child = Bun.spawn([join(dir, "bin", "orthrus"), "uninstall"], {
    cwd: dir,
    env: environment(),
    terminal: {
      data(_, data) {
        screen += new TextDecoder().decode(data);
        if (screen.includes("[y/N]")) asked.resolve();
      },
    },
  });
  await asked.promise;
  // The state folder did not exist, and the command link is now a file of the user.
  expect((await orthrus(["service", "start"])).code).toBe(0);
  rmSync(links[0]!);
  writeFileSync(links[0]!, "a file of the user");
  child.terminal!.write("y\r");
  expect(await child.exited).toBe(0);
  child.terminal!.close();
  expect(existsSync(state)).toBe(false);
  expect(existsSync(links[0]!)).toBe(true);
  expect(screen).toContain("Left alone, because it changed");
}, 30_000);

test("options belong to uninstall only, and it takes no words", () => {
  expect(parse(["uninstall"])).toEqual({ name: "uninstall", dryRun: false, force: false });
  expect(parse(["uninstall", "-f", "--dry-run"])).toEqual({ name: "uninstall", dryRun: true, force: true });
  expect(parse(["mini", "--force"])).toEqual({ name: "error", message: "Unknown option." });
  expect(parse(["service", "stop", "-f"])).toEqual({ name: "error", message: "Unknown option." });
  expect(parse(["uninstall", "sk-secret"])).toEqual({
    name: "error",
    message: "uninstall takes only --dry-run and --force.",
  });
});
