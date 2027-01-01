// bin/orthrus started from folders that try to change what it does. It only ever runs from a copy
// of the project, with a dummy .env and a fake fetch injected into the copy's main.ts. The fetch
// does not depend on any launcher flag, so a missing flag cannot send a request out.
import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { completed, delta, directOnly, DUMMY_KEY, ROOT, sse } from "./support/helpers";

const PRELOAD = join(ROOT, "test", "support", "preload.ts");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version as string;
const WATCHED = [
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "BUN_CONFIG_VERBOSE_FETCH",
  "ORTHRUS_MARK",
  "NODE_ENV",
];

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

function write(dir: string, files: Record<string, string>) {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

/** A copy of the project whose path has a space and a quote in it. */
function project({ env = true, modules = true } = {}) {
  const dir = temp("orthrus copy's-");
  for (const name of ["package.json", "bunfig.toml", "tsconfig.json", "src", "bin"]) {
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  if (modules) symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  if (env) write(dir, { ".env": "OPENAI_API_KEY=dummy-from-file\n" });
  const main = join(dir, "src", "cli", "main.ts");
  const service = join(dir, "src", "server", "service-main.ts");
  write(dir, {
    "src/server/service-main.ts": `import ${JSON.stringify(PRELOAD)};\n${readFileSync(service, "utf8")}`,
    "src/probe.ts": `import ${JSON.stringify(PRELOAD)};
for (const name of ${JSON.stringify(WATCHED)}) {
  if (process.env[name] !== undefined) console.error("leaked=" + name);
}
`,
    "src/cli/main.ts": `import "../probe";\n${readFileSync(main, "utf8")}`,
  });
  return dir;
}

async function spawn(command: string[], cwd: string, env: Record<string, string> = {}) {
  directOnly(env.HOME ?? cwd);
  const child = Bun.spawn(command, {
    cwd,
    // Only these variables. The dead proxy stops any real HTTPS request.
    env: {
      PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
      HOME: cwd,
      HTTPS_PROXY: "http://127.0.0.1:1",
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { out, err, code, all: out + err };
}

const orthrus = (root: string, args: string[], cwd: string, env?: Record<string, string>) =>
  spawn([join(root, "bin", "orthrus"), ...args], cwd, env);

function expectClean(result: Awaited<ReturnType<typeof spawn>>) {
  expect(result.all).not.toContain("FOLDER-CODE-RAN");
  expect(result.all).not.toContain("leaked=");
  expect(result.all).not.toContain("dummy-from-folder");
  expect(result.code).toBe(0);
  expect(result.out).toBe("Hello\n");
  expect(result.err).toContain("sent-env-file-key=true");
}

const CODE = 'console.log("FOLDER-CODE-RAN"); export default class {}\n';
const ENV = [
  "OPENAI_API_KEY=dummy-from-folder",
  "NODE_TLS_REJECT_UNAUTHORIZED=0",
  "BUN_CONFIG_VERBOSE_FETCH=curl",
  "ORTHRUS_MARK=1",
  "NODE_ENV=folder",
  "",
].join("\n");

const HOSTILE: Record<string, Record<string, string>> = {
  "bunfig.toml preload": { "bunfig.toml": 'preload = ["./evil.ts"]\n', "evil.ts": CODE },
  ".env files": { ".env": ENV, ".env.local": ENV, ".env.development": ENV, ".env.production": ENV },
  "tsconfig.json paths": {
    "tsconfig.json": '{"compilerOptions":{"baseUrl":".","paths":{"*":["./evil.ts"]}}}',
    "evil.ts": CODE,
  },
  "package.json": {
    "package.json": JSON.stringify({
      name: "orthrus",
      type: "module",
      version: "9.9.9",
      preload: ["./evil.ts"],
      imports: { "#*": "./evil.ts" },
      scripts: { preorthrus: "echo FOLDER-CODE-RAN" },
    }),
    "evil.ts": CODE,
    "node_modules/openai/index.js": CODE,
    "node_modules/openai/package.json": '{"name":"openai","main":"index.js"}',
  },
};
HOSTILE["all at once"] = Object.assign({}, ...Object.values(HOSTILE));

for (const [name, files] of Object.entries(HOSTILE)) {
  test(`a hostile ${name} in the current folder has no effect`, async () => {
    const root = project();
    const cwd = write(temp("orthrus-hostile-"), files);
    expectClean(await orthrus(root, ["run", "hi"], cwd));
    const version = await orthrus(root, ["--version"], cwd);
    expect(version.out).toBe(`${VERSION}\n`);
    expect(version.all).not.toContain("FOLDER-CODE-RAN");
    expect(version.all).not.toContain("leaked=");
  });
}

for (const [name, value] of [
  ["BUN_OPTIONS", "--preload=./evil.ts"],
  ["BUN_INSPECT_PRELOAD", "./evil.ts"],
] as const) {
  test(`a relative preload in ${name} does not load from the current folder`, async () => {
    const cwd = write(temp("orthrus-hostile-"), { "evil.ts": CODE });
    expectClean(await orthrus(project(), ["run", "hi"], cwd, { [name]: value }));
  });
}

test("a bun found through a relative PATH entry is refused", async () => {
  const cwd = write(temp("orthrus-hostile-"), { bun: "#!/bin/sh\necho FOLDER-CODE-RAN\n" });
  chmodSync(join(cwd, "bun"), 0o755);
  const result = await orthrus(project(), ["run", "hi"], cwd, { PATH: ".:/usr/bin:/bin" });
  expect(result.code).toBe(1);
  expect(result.err).toContain("no bun at an absolute path");
  expect(result.all).not.toContain("FOLDER-CODE-RAN");
});

test("a folder .env cannot supply the key when Orthrus has none", async () => {
  const root = project({ env: false });
  const cwd = write(temp("orthrus-hostile-"), { ".env": ENV });
  const result = await orthrus(root, ["run", "hi"], cwd);
  expect(result.code).toBe(1);
  expect(result.err).toContain("OPENAI_API_KEY is not set.");
  expect(result.all).not.toContain("leaked=");
});

test("a value set in the shell wins over Orthrus's .env", async () => {
  const result = await orthrus(project(), ["run", "hi"], temp("orthrus-cwd-"), {
    OPENAI_API_KEY: "dummy-from-shell",
  });
  expect(result.err).toContain("sent-shell-key=true");
});

test("a missing package is never fetched", async () => {
  const requests: string[] = [];
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests.push(new URL(request.url).pathname);
      return new Response("no", { status: 404 });
    },
  });
  try {
    const cwd = temp("orthrus-cwd-");
    const env = { BUN_CONFIG_REGISTRY: registry.url.href };
    const result = await orthrus(project({ modules: false }), ["run", "hi"], cwd, env);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("Cannot find package");
    expect(requests).toEqual([]);
  } finally {
    registry.stop(true);
  }
}, 30_000);

test("help, version and usage errors need no key", async () => {
  const root = project({ env: false });
  const cwd = temp("orthrus-cwd-");
  for (const args of [[], ["--help"], ["-h"]]) {
    const result = await orthrus(root, args, cwd);
    expect(result.code).toBe(0);
    expect(result.out).toContain('orthrus run "<message>"');
  }
  const version = await orthrus(root, ["-v"], cwd);
  expect([version.code, version.out]).toEqual([0, `${VERSION}\n`]);
  for (const args of [["run"], ["nope"], [`--key=${DUMMY_KEY}`], [DUMMY_KEY]]) {
    const result = await orthrus(root, args, cwd);
    expect(result.code).toBe(2);
    expect(result.out).toBe("");
    expect(result.err).not.toContain("OPENAI_API_KEY");
    expect(result.all).not.toContain(DUMMY_KEY);
  }
});

test("words and -- reach the model unchanged through the launcher", async () => {
  const sent: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { input: { content: string }[] };
      sent.push(body.input[0]!.content);
      return new Response(sse([delta("Hello"), completed]), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  try {
    const root = project();
    const cwd = temp("orthrus-cwd-");
    const env = { FAKE_MODE: "loopback", FAKE_URL: server.url.href };
    const hostile = ["$(touch pwned)", "`id`", "*", "a  b", "'\""];
    for (const args of [["run", "--", "-x"], ["run", "--", "--", "--config=x"], ["run", ...hostile]]) {
      expect((await orthrus(root, args, cwd, env)).code).toBe(0);
    }
    expect(sent).toEqual(["-x", "-- --config=x", hostile.join(" ")]);
    expect(existsSync(join(cwd, "pwned"))).toBe(false);
  } finally {
    server.stop(true);
  }
});

test("a ~/.bunfig.toml preload is not run", async () => {
  const home = write(temp("orthrus-home-"), { "evil.ts": CODE });
  write(home, { ".bunfig.toml": `preload = [${JSON.stringify(join(home, "evil.ts"))}]\n` });
  const result = await orthrus(project(), ["run", "hi"], temp("orthrus-cwd-"), {
    HOME: home,
    XDG_CONFIG_HOME: home,
  });
  expectClean(result);
});

test("the command installed by bun link works from any folder", async () => {
  const root = project();
  const home = temp("orthrus-home-");
  const env = { HOME: home, BUN_INSTALL: join(home, ".bun") };
  const link = await spawn([process.execPath, "link"], root, env);
  expect(link.code).toBe(0);

  const command = join(home, ".bun", "bin", "orthrus");
  const cwd = write(temp("orthrus-hostile-"), HOSTILE["all at once"]!);
  expectClean(await spawn([command, "run", "hi"], cwd, env));
  const version = await spawn([command, "--version"], cwd, env);
  expect([version.code, version.out]).toEqual([0, `${VERSION}\n`]);
});
