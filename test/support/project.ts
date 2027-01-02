// A copy of the project whose command and service use the fake fetch, with a dummy key and a
// temporary home and state folder.
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { ROOT } from "./helpers";

const PRELOAD = join(ROOT, "test", "support", "preload.ts");

export function project() {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-copy-"));
  for (const name of ["package.json", "bunfig.toml", "tsconfig.json", "src", "bin"]) {
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, ".env"), "OPENAI_API_KEY=dummy-from-file\n");
  for (const name of ["src/cli/main.ts", "src/server/service-main.ts"]) {
    const file = join(dir, name);
    writeFileSync(file, `import ${JSON.stringify(PRELOAD)};\n${readFileSync(file, "utf8")}`);
  }
  const state = join(dir, "state", "orthrus");
  const file = join(state, "service.json");
  const environment = (env: Record<string, string> = {}) => ({
    PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
    HOME: dir,
    XDG_STATE_HOME: join(dir, "state"),
    HTTPS_PROXY: "http://127.0.0.1:1",
    ...env,
  });
  async function orthrus(args: string[], env: Record<string, string> = {}, input = "", cwd = dir) {
    const child = Bun.spawn([join(dir, "bin", "orthrus"), ...args], {
      cwd,
      env: environment(env),
      stdin: Buffer.from(input),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { out, err, code };
  }
  const read = () => JSON.parse(readFileSync(file, "utf8")) as { url: string; pid: number; token: string };
  /** Stops a service that the test left running, then removes the copy. */
  async function cleanup() {
    await orthrus(["service", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  }
  return { dir, state, file, read, environment, orthrus, cleanup };
}
