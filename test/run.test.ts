// The CLI and the launcher only ever run from a copy of the project, because they read the .env
// beside their own source. The repository's .env is never read.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { completed, delta, directOnly, DUMMY_KEY, ROOT, sse } from "./support/helpers";

const PRELOAD = join(ROOT, "test", "support", "preload.ts");
let empty: string;
let copy: string;
let MAIN: string;

beforeAll(async () => {
  empty = mkdtempSync(join(tmpdir(), "orthrus-run-"));
  directOnly(empty);
  copy = await project(false);
  rmSync(join(copy, ".env"));
  MAIN = join(copy, "src", "cli", "main.ts");
});
afterAll(() => {
  rmSync(empty, { recursive: true, force: true });
  rmSync(copy, { recursive: true, force: true });
});

/** The child gets only these variables, never the caller's environment. */
function clean(extra: Record<string, string>) {
  // The launcher finds `bun` on PATH, so the Bun that runs the tests comes first.
  const path = [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter);
  return { PATH: path, HOME: empty, ...extra };
}

async function run(command: string[], env: Record<string, string>, cwd = empty) {
  if (env.HOME) directOnly(env.HOME);
  const child = Bun.spawn(command, { cwd, env: clean(env), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { out, err, code };
}

const ask = (words: string[], env: Record<string, string> = {}) =>
  run([process.execPath, "--preload", PRELOAD, MAIN, "run", ...words], env);

test("no message prints usage and exits 2", async () => {
  for (const args of [[], ["  ", "\n"]]) {
    const result = await ask(args, { OPENAI_API_KEY: DUMMY_KEY });
    expect(result.code).toBe(2);
    expect(result.err).toContain('orthrus run "<message>"');
    expect(result.out + result.err).not.toContain(DUMMY_KEY);
  }
});

test("a missing or blank key gives a clear message and exits 1", async () => {
  for (const env of [{}, { OPENAI_API_KEY: "" }, { OPENAI_API_KEY: "  \n" }]) {
    const result = await ask(["hi"], env as Record<string, string>);
    expect(result.code).toBe(1);
    expect(result.err).toContain("OPENAI_API_KEY is not set.");
    expect(result.out).toBe("");
  }
});

test("success prints the answer and the token use", async () => {
  const result = await ask(["hi"], { OPENAI_API_KEY: DUMMY_KEY });
  expect(result.code).toBe(0);
  expect(result.out).toBe("Hello\n");
  expect(result.err).toContain("tokens: 3 in, 2 out");
  expect(result.out + result.err).not.toContain(DUMMY_KEY);
});

test("control characters in model text do not reach the terminal", async () => {
  const result = await ask(["hi"], { OPENAI_API_KEY: DUMMY_KEY, FAKE_MODE: "controls" });
  expect(result.code).toBe(0);
  expect(result.out).toBe("a[31mb]0;titlec\n\td2Jé\n");
});

test("a 401 exits 1 and does not print the key", async () => {
  const result = await ask(["hi"], { OPENAI_API_KEY: DUMMY_KEY, FAKE_MODE: "401" });
  expect(result.code).toBe(1);
  expect(result.err).toContain("OpenAI refused the API key (401).");
  expect(result.out + result.err).not.toContain(DUMMY_KEY);
});

test("a key with a line break inside is not printed", async () => {
  // Real fetch against a closed local port, so that the real header checks run.
  const result = await ask(["hi"], {
    OPENAI_API_KEY: `${DUMMY_KEY}\nsecond-part`,
    FAKE_MODE: "loopback",
    FAKE_URL: "http://127.0.0.1:1/",
  });
  expect(result.code).toBe(1);
  expect(result.out + result.err).not.toContain(DUMMY_KEY);
  expect(result.out + result.err).not.toContain("second-part");
}, 20_000);

test("Ctrl-C stops the answer and exits 130", async () => {
  const child = Bun.spawn([process.execPath, "--preload", PRELOAD, MAIN, "run", "hi"], {
    cwd: empty,
    env: clean({ OPENAI_API_KEY: DUMMY_KEY, FAKE_MODE: "hang" }),
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = child.stdout.getReader();
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toBe("Hello");
  child.kill("SIGINT");
  expect(await child.exited).toBe(130);
  expect(await new Response(child.stderr).text()).toContain("Stopped.");
  reader.releaseLock();
});

for (const setting of ["curl", "true", "1"]) {
  test(`BUN_CONFIG_VERBOSE_FETCH=${setting} cannot print the key`, async () => {
    let received = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        if (request.headers.get("authorization") === `Bearer ${DUMMY_KEY}`) received++;
        return new Response(sse([delta("Hello"), completed]), {
          headers: { "content-type": "text/event-stream" },
        });
      },
    });
    try {
      const env = {
        OPENAI_API_KEY: DUMMY_KEY,
        FAKE_URL: server.url.href,
        BUN_CONFIG_VERBOSE_FETCH: setting,
      };
      const control = await ask(["hi"], { ...env, FAKE_MODE: "loopback-control" });
      const guarded = await ask(["hi"], { ...env, FAKE_MODE: "loopback" });

      expect(control.code).toBe(0);
      expect(guarded.code).toBe(0);
      expect(received).toBe(2);
      // Control: in "curl" mode Bun prints the key without the guard. In the other modes
      // Bun 1.5.0 redacts the header itself.
      if (setting === "curl") expect(control.out + control.err).toContain(DUMMY_KEY);
      expect(guarded.out + guarded.err).not.toContain(DUMMY_KEY);
    } finally {
      server.stop(true);
    }
  });
}

test("NODE_TLS_REJECT_UNAUTHORIZED=0 cannot send the key past a bad certificate", async () => {
  // A throwaway self-signed certificate, made for each run, so that no key is committed.
  const key = join(empty, "tls-key.pem");
  const cert = join(empty, "tls-cert.pem");
  const openssl = await run(
    [
      ...["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
      ...["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"],
      ...["-keyout", key, "-out", cert],
    ],
    {},
  );
  expect(openssl.code).toBe(0);

  let received = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(cert) },
    fetch(request) {
      if (request.headers.get("authorization") === `Bearer ${DUMMY_KEY}`) received++;
      return new Response(sse([delta("Hello"), completed]), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  try {
    const env = {
      OPENAI_API_KEY: DUMMY_KEY,
      FAKE_URL: server.url.href,
      NODE_TLS_REJECT_UNAUTHORIZED: "0",
    };
    const guarded = await ask(["hi"], { ...env, FAKE_MODE: "loopback" });
    expect(guarded.code).toBe(1);
    expect(guarded.err).toContain("Could not reach OpenAI.");
    expect(received).toBe(0);

    // Control: without the guard, the key reaches the server.
    const control = await ask(["hi"], { ...env, FAKE_MODE: "loopback-no-tls" });
    expect(control.code).toBe(0);
    expect(received).toBe(1);
  } finally {
    server.stop(true);
  }
}, 30_000);

/** A copy of the project outside the repository, with a dummy .env and a fake fetch. */
function project(preload: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-project-"));
  for (const name of ["package.json", "bunfig.toml", "tsconfig.json", "src", "bin"]) {
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  const service = join(dir, "src", "server", "service-main.ts");
  writeFileSync(service, `import ${JSON.stringify(PRELOAD)};\n${readFileSync(service, "utf8")}`);
  writeFileSync(join(dir, ".env"), "OPENAI_API_KEY=dummy-from-file\n");
  if (preload) {
    // Top-level keys must come before the first table.
    const config = join(dir, "bunfig.toml");
    const original = Bun.file(config);
    return original.text().then((body) => {
      writeFileSync(config, `preload = [${JSON.stringify(PRELOAD)}]\n${body}`);
      return dir;
    });
  }
  return Promise.resolve(dir);
}

test("a direct call reads the .env of its own folder, and the shell value wins", async () => {
  const dir = await project(true);
  try {
    const command = [process.execPath, "run", "orthrus", "run", "hi"];
    const fromFile = await run(command, {}, dir);
    expect(fromFile.code).toBe(0);
    expect(fromFile.err).toContain("sent-env-file-key=true");

    const fromShell = await run(command, { OPENAI_API_KEY: "dummy-from-shell" }, dir);
    expect(fromShell.err).toContain("sent-shell-key=true");

    const main = join(dir, "src", "cli", "main.ts");
    const elsewhere = await run([process.execPath, "--preload", PRELOAD, main, "run", "hi"], {});
    expect(elsewhere.code).toBe(0);
    expect(elsewhere.err).toContain("sent-env-file-key=true");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a test process in a folder with .env does not get the key", async () => {
  const dir = await project(false);
  try {
    appendFileSync(
      join(dir, "probe.test.ts"),
      `import { test } from "bun:test";
test("probe", () => console.log("key-present=" + (process.env.OPENAI_API_KEY !== undefined)));
`,
    );
    const command = [process.execPath, "test", "./probe.test.ts"];
    const guarded = await run(command, {}, dir);
    expect(guarded.code).toBe(0);
    expect(guarded.out).toContain("key-present=false");

    // Control: without `env = false`, Bun does load the file.
    rmSync(join(dir, "bunfig.toml"));
    const control = await run(command, {}, dir);
    expect(control.out).toContain("key-present=true");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
