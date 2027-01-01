// The automatic start of the service (ADR 0002), in a copy of the project with a temporary home.
import { afterEach, expect, test } from "bun:test";
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/cli/args";
import { project } from "./support/project";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function copy() {
  const made = project();
  /** The service processes of this copy. */
  const services = () =>
    readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name))
      .filter((name) => {
        try {
          return readFileSync(`/proc/${name}/cmdline`, "utf8").includes(join(made.dir, "src/server/service-main.ts"));
        } catch {
          return false;
        }
      })
      .map(Number);
  cleanups.push(async () => {
    await made.cleanup();
    for (const pid of services()) process.kill(pid, "SIGKILL"); // Started by this test.
  });
  return { ...made, services };
}

test("run starts the service, and the next command uses the same one", async () => {
  const { state, file, read, orthrus, services } = copy();
  const first = await orthrus(["run", "hi"]);
  expect([first.code, first.out]).toEqual([0, "Hello\n"]);
  const { pid, token } = read();
  expect(first.err).toContain(`Started the background service (process ${pid}).`);
  expect(first.err).not.toContain("sent-"); // The client did not call the model.
  const second = await orthrus(["mini"], {}, "one\n");
  expect([second.code, second.out]).toEqual([0, "Hello\n"]);
  expect(second.err).not.toContain("Started");
  expect(read().pid).toBe(pid);
  expect(services()).toEqual([pid]);
  expect(statSync(state).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(first.err + second.err).not.toContain(token);
  expect(first.err + second.err).not.toContain("dummy-from-file");
});

test("a service with other code is replaced", async () => {
  const { dir, read, orthrus, services } = copy();
  expect((await orthrus(["run", "hi"])).code).toBe(0);
  const old = read();
  appendFileSync(join(dir, "src", "text.ts"), "// changed\n");
  expect((await orthrus(["service", "status"])).out).toContain("It runs other code");
  const result = await orthrus(["run", "hi"]);
  expect([result.code, result.out]).toEqual([0, "Hello\n"]);
  expect(result.err).toContain("Replacing the background service");
  const now = read();
  expect(now.pid).not.toBe(old.pid);
  expect(now.token).not.toBe(old.token);
  expect(services()).toEqual([now.pid]);
  expect((await orthrus(["run", "hi"])).err).not.toContain("Replacing");
});

test("commands at the same time end with one service", async () => {
  const { orthrus, services, read } = copy();
  const results = await Promise.all([1, 2, 3, 4].map(() => orthrus(["run", "hi"])));
  for (const result of results) {
    expect([result.code, result.out]).toEqual([0, "Hello\n"]);
    expect(result.err).toContain("Using the background service");
  }
  expect(services()).toEqual([read().pid]);
}, 30_000);

test("set disabled true: nothing is started or used, and unset turns it on again", async () => {
  const { file, read, orthrus, services } = copy();
  const off = await orthrus(["service", "set", "disabled", "true"]);
  expect([off.code, off.out]).toEqual([0, "Automatic use of the service is off.\n"]);
  const direct = await orthrus(["run", "hi"]);
  expect(direct.err).toContain("sent-env-file-key=true");
  expect(existsSync(file)).toBe(false);
  expect(services()).toEqual([]);

  // A service started by hand still works, and run leaves it alone.
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const { pid } = read();
  expect((await orthrus(["run", "hi"])).err).toContain("sent-env-file-key=true");
  expect((await orthrus(["service", "status"])).out).toContain("Automatic use of the service is off.");

  expect((await orthrus(["service", "unset", "disabled"])).out).toBe("Automatic use of the service is on.\n");
  expect((await orthrus(["run", "hi"])).err).toContain(`Using the background service (process ${pid}).`);
});

test("without a key nothing starts, and the reason is said once", async () => {
  const { dir, file, orthrus, services } = copy();
  writeFileSync(join(dir, ".env"), "");
  const result = await orthrus(["run", "hi"]);
  expect(result.code).toBe(1);
  expect(result.err.match(/OPENAI_API_KEY is not set\./g)).toHaveLength(1);
  expect(result.err).not.toContain("Warning");
  expect(existsSync(file)).toBe(false);
  expect(services()).toEqual([]);
});

test("a service that cannot start gives a warning and a direct call", async () => {
  const { dir, orthrus } = copy();
  const main = join(dir, "src", "server", "service-main.ts");
  writeFileSync(main, `process.exit(4);\n`);
  const result = await orthrus(["run", "hi"]);
  expect([result.code, result.out]).toEqual([0, "Hello\n"]);
  expect(result.err).toContain("did not start. Calling the model directly.");
});

test("Ctrl-C during the automatic start ends the service that is starting", async () => {
  const { dir, environment, services } = copy();
  const pidFile = join(dir, "pid");
  const main = join(dir, "src", "server", "service-main.ts");
  const hang = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
await Bun.sleep(60_000);
`;
  writeFileSync(main, hang + readFileSync(main, "utf8"));
  const child = Bun.spawn([join(dir, "bin", "orthrus"), "run", "hi"], {
    cwd: dir,
    env: environment(),
    stdout: "pipe",
    stderr: "pipe",
  });
  for (let i = 0; i < 500 && !existsSync(pidFile); i++) await Bun.sleep(10);
  expect(existsSync(pidFile)).toBe(true);
  await Bun.sleep(50);
  child.kill("SIGINT");
  expect(await child.exited).toBe(130);
  expect(await new Response(child.stdout).text()).toBe("");
  for (let i = 0; i < 100 && services().length; i++) await Bun.sleep(10);
  expect(services()).toEqual([]);
});

test("the setting takes only these forms", () => {
  expect(parse(["service", "set", "disabled", "true"])).toEqual({ name: "service", action: "disable" });
  expect(parse(["service", "set", "disabled", "false"])).toEqual({ name: "service", action: "enable" });
  expect(parse(["service", "unset", "disabled"])).toEqual({ name: "service", action: "enable" });
  for (const words of [["set"], ["set", "disabled"], ["set", "disabled", "yes"], ["unset"], ["start", "x"]]) {
    expect(parse(["service", ...words]).name).toBe("error");
  }
});
