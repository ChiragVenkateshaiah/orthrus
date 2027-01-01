// The background service. The server runs in this process with a scripted model; the commands run
// in a copy of the project with a temporary state folder, a dummy key and a fake fetch.
import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { HISTORY_CAP } from "../src/cli/chat";
import { FakeModel } from "../src/model/fake";
import type { ModelClient } from "../src/model/types";
import { serve, type Service } from "../src/server/app";
import { proof } from "../src/server/protocol";
import { DUMMY_KEY, HELLO, ROOT } from "./support/helpers";

const PRELOAD = join(ROOT, "test", "support", "preload.ts");
const NONCE = "ab".repeat(32);

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function start(model: ModelClient) {
  const service = serve(model, () => {});
  cleanups.push(() => service.stop());
  return service;
}

function post(service: Service, path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(service.url + path, {
    method: "POST",
    headers: { authorization: `Bearer ${service.token}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Sends one piece of text and then stays silent until it is aborted or `release` is called. */
function waiting() {
  const signals: AbortSignal[] = [];
  const gate = Promise.withResolvers<void>();
  const model: ModelClient = {
    async *stream(_, { signal } = {}) {
      signals.push(signal!);
      yield { type: "text", text: "a" };
      signal!.addEventListener("abort", () => gate.resolve());
      await gate.promise;
      yield { type: "done" };
    },
  };
  return { model, signals, release: () => gate.resolve() };
}

test("the token, the Host header and the lack of an Origin header are required", async () => {
  const model = new FakeModel([{ type: "done" }]);
  const service = start(model);
  const body = { messages: HELLO };
  for (const authorization of ["", "Bearer " + "0".repeat(64), service.token]) {
    expect((await post(service, "/stream", body, { authorization })).status).toBe(401);
    expect((await post(service, "/stop", {}, { authorization })).status).toBe(401);
  }
  const port = new URL(service.url).port;
  for (const headers of [{ host: `localhost:${port}` }, { origin: service.url }]) {
    for (const path of ["/challenge", "/stream", "/stop", "/nope"]) {
      expect((await post(service, path, { nonce: NONCE }, headers as never)).status).toBe(403);
    }
  }
  expect(model.requests).toEqual([]);
});

test("the proof covers the nonce and the port", async () => {
  const service = start(new FakeModel([]));
  const port = Number(new URL(service.url).port);
  const response = await post(service, "/challenge", { nonce: NONCE }, { authorization: "" });
  expect(await response.json()).toEqual({ proof: proof(service.token, NONCE, port) });
  expect(proof(service.token, NONCE, port + 1)).not.toBe(proof(service.token, NONCE, port));
  expect((await post(service, "/challenge", { nonce: "ab" })).status).toBe(400);
  const large = { nonce: NONCE, padding: "x".repeat(1024) };
  expect((await post(service, "/challenge", large)).status).toBe(413);
});

test("events arrive one per line; bad and large requests are refused", async () => {
  const model = new FakeModel([{ type: "text", text: "a\nb" }, { type: "done" }]);
  const service = start(model);
  const response = await post(service, "/stream", { messages: HELLO });
  expect(await response.text()).toBe('{"type":"text","text":"a\\nb"}\n{"type":"done"}\n');
  for (const body of ["{", { messages: [] }, { messages: [{ role: "x", content: "" }] }]) {
    expect((await post(service, "/stream", body)).status).toBe(400);
  }
  expect((await post(service, "/stream", "x".repeat(11 * 1024 * 1024))).status).toBe(413);
  // The largest history of `mini`, in the characters that take the most room.
  const full = { messages: [{ role: "user", content: "\x01".repeat(HISTORY_CAP) }] };
  expect((await post(service, "/stream", full)).status).toBe(200);
});

test("a client that goes away aborts the model's request", async () => {
  const { model, signals } = waiting();
  const service = start(model);
  const controller = new AbortController();
  const response = await fetch(`${service.url}/stream`, {
    method: "POST",
    headers: { authorization: `Bearer ${service.token}` },
    body: JSON.stringify({ messages: HELLO }),
    signal: controller.signal,
  });
  await response.body!.getReader().read();
  controller.abort();
  for (let i = 0; i < 100 && !signals[0]!.aborted; i++) await Bun.sleep(10);
  expect(signals[0]!.aborted).toBe(true);
});

test("stop ends an open stream with an error and aborts the model's request", async () => {
  const { model, signals } = waiting();
  const service = start(model);
  const response = await post(service, "/stream", { messages: HELLO });
  const text = response.text();
  await Bun.sleep(50);
  expect((await post(service, "/stop", {})).status).toBe(200);
  expect(await text).toContain("The service was stopped.");
  expect(signals[0]!.aborted).toBe(true);
});

test("a stream that is quiet for longer than the idle timeout is not cut", async () => {
  const { model, release } = waiting();
  const service = start(model);
  const response = await post(service, "/stream", { messages: HELLO });
  setTimeout(release, 12_000);
  expect(await response.text()).toContain('{"type":"done"}');
}, 20_000);

/** A copy of the project whose service and command use the fake fetch. */
function project() {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-service-"));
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
  async function orthrus(args: string[], env: Record<string, string> = {}, input = "") {
    const child = Bun.spawn([join(dir, "bin", "orthrus"), ...args], {
      cwd: dir,
      env: {
        PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
        HOME: dir,
        XDG_STATE_HOME: join(dir, "state"),
        HTTPS_PROXY: "http://127.0.0.1:1",
        ...env,
      },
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
  cleanups.push(async () => {
    await orthrus(["service", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  const file = join(state, "service.json");
  const read = () => JSON.parse(readFileSync(file, "utf8")) as { url: string; pid: number; token: string };
  return { dir, state, file, read, orthrus };
}

test("start, status, run, mini and stop", async () => {
  const { state, file, read, orthrus } = project();
  // A proxy that answers everything: no loopback request may reach it.
  let proxied = 0;
  const proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(`${++proxied}`) });
  cleanups.push(() => proxy.stop(true));
  const env = { HTTP_PROXY: proxy.url.href, http_proxy: proxy.url.href, BUN_CONFIG_VERBOSE_FETCH: "curl" };

  expect((await orthrus(["service", "status"])).out).toBe("Not running.\n");
  const started = await orthrus(["service", "start"], env);
  expect(started.code).toBe(0);
  const { pid, token } = read();
  expect(statSync(state).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(statSync(`/proc/${pid}/cwd`).ino).toBe(statSync("/").ino);
  expect(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ")[3]).toBe(String(pid));

  const again = await orthrus(["service", "start"], env);
  expect([again.code, again.err]).toEqual([1, `The service already runs (process ${pid}).\n`]);

  const status = await orthrus(["service", "status"], env);
  const run = await orthrus(["run", "hi"], env);
  const mini = await orthrus(["mini"], env, "one\ntwo\n");
  expect(status.out).toContain(`(process ${pid}, version`);
  expect([run.code, run.out]).toEqual([0, "Hello\n"]);
  expect([mini.code, mini.out]).toEqual([0, "Hello\nHello\n"]);
  for (const result of [run, mini]) {
    expect(result.err).toContain(`Using the background service (process ${pid}).`);
    expect(result.err).not.toContain("sent-"); // The client did not call the model.
  }
  const stopped = await orthrus(["service", "stop"], env);
  expect([stopped.code, stopped.out]).toEqual([0, "Stopped.\n"]);
  expect(existsSync(file)).toBe(false);
  expect(proxied).toBe(0);
  for (const result of [started, status, run, mini, stopped]) {
    expect(result.out + result.err).not.toContain(token);
    expect(result.out + result.err).not.toContain("dummy-from-file");
  }
  expect((await orthrus(["service", "start"])).code).toBe(0); // At once after a stop.
}, 30_000);

test("Ctrl-C on an answer from the service exits 130", async () => {
  const { dir, orthrus } = project();
  expect((await orthrus(["service", "start"], { FAKE_MODE: "hang" })).code).toBe(0);
  const child = Bun.spawn([join(dir, "bin", "orthrus"), "run", "hi"], {
    cwd: dir,
    env: {
      PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
      HOME: dir,
      XDG_STATE_HOME: join(dir, "state"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const first = await child.stdout.getReader().read();
  expect(new TextDecoder().decode(first.value)).toBe("Hello");
  child.kill("SIGINT");
  expect(await child.exited).toBe(130);
  expect(await new Response(child.stderr).text()).toContain("Stopped.");
}, 30_000);

test("after a crash, run calls directly and the next start works", async () => {
  const { read, orthrus } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const first = read();
  process.kill(first.pid, "SIGKILL"); // The service this test started.
  await Bun.sleep(100);
  const run = await orthrus(["run", "hi"]);
  expect(run.code).toBe(0);
  expect(run.err).toContain("did not answer its challenge");
  expect(run.err).toContain("sent-env-file-key=true");
  expect((await orthrus(["service", "status"])).out).toContain("Not running.");
  expect((await orthrus(["service", "start"])).code).toBe(0);
  expect(read().token).not.toBe(first.token);
}, 30_000);

test("an impostor on the registered port gets neither the token nor the prompt", async () => {
  const { state, file, orthrus } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  expect((await orthrus(["service", "stop"])).code).toBe(0);
  const seen: string[] = [];
  const impostor = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      seen.push(request.headers.get("authorization") ?? "", await request.text());
      return Response.json({ proof: "0".repeat(64) });
    },
  });
  cleanups.push(() => impostor.stop(true));
  const record = { url: `http://127.0.0.1:${impostor.port}`, pid: 1, token: "c".repeat(64), version: "1" };
  expect(statSync(state).isDirectory()).toBe(true);
  writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  for (const args of [["run", "secret-prompt"], ["service", "stop"]]) {
    const result = await orthrus(args);
    expect(result.out + result.err).not.toContain(record.token);
  }
  expect(seen.join()).not.toContain(record.token);
  expect(seen.join()).not.toContain("secret-prompt");
  rmSync(file);
});

test("no key, or a folder open to others, stops the start", async () => {
  const { dir, state, file, orthrus } = project();
  rmSync(join(dir, ".env"));
  const noKey = await orthrus(["service", "start"]);
  expect(noKey.code).toBe(1);
  expect(noKey.err).toBe((await orthrus(["run", "hi"])).err);
  expect(noKey.err).toContain("OPENAI_API_KEY is not set.");
  expect(existsSync(file)).toBe(false);

  chmodSync(state, 0o755);
  const open = await orthrus(["service", "start"], { OPENAI_API_KEY: DUMMY_KEY });
  expect(open.code).toBe(1);
  expect(open.err).toContain("not safe to use");
  expect(existsSync(file)).toBe(false);
  chmodSync(state, 0o700);
});

test("a live service without its registration is reported by status and stop", async () => {
  const { file, read, orthrus } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  const { pid } = read();
  rmSync(file);
  try {
    for (const command of ["status", "stop"]) {
      const result = await orthrus(["service", command]);
      expect([result.code, result.out]).toEqual([1, ""]);
      expect(result.err).toContain("holds the lock but has no registration");
    }
  } finally {
    process.kill(pid, "SIGKILL"); // The service this test started.
  }
}, 30_000);

test.each([
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const)("%s during start ends the service that is starting", async (signal, code) => {
  const { dir, orthrus } = project();
  const pidFile = join(dir, "pid");
  const main = join(dir, "src", "server", "service-main.ts");
  // A service that never gets as far as its registration.
  const hang = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
await Bun.sleep(60_000);
`;
  writeFileSync(main, hang + readFileSync(main, "utf8"));
  const child = Bun.spawn([join(dir, "bin", "orthrus"), "service", "start"], {
    cwd: dir,
    env: {
      PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
      HOME: dir,
      XDG_STATE_HOME: join(dir, "state"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const written = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0);
  for (let i = 0; i < 500 && !written(); i++) await Bun.sleep(10);
  const pid = written();
  expect(pid).toBeGreaterThan(0);
  // A zombie (Z), and a process that the system is removing (X), have ended too.
  const alive = () => {
    try {
      return !/\) [ZXx] /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
    } catch {
      return false;
    }
  };
  cleanups.push(() => {
    if (alive()) process.kill(pid, "SIGKILL");
  });
  child.kill(signal);
  expect(await child.exited).toBe(code);
  for (let i = 0; i < 100 && alive(); i++) await Bun.sleep(10);
  expect(alive()).toBe(false);
  expect(await new Response(child.stderr).text()).toContain("The service was not started.");
  expect((await orthrus(["service", "status"])).out).toBe("Not running.\n");
}, 30_000);

test("a .env that cannot be read is not reported as a missing key", async () => {
  const { dir, orthrus } = project();
  rmSync(join(dir, ".env"));
  mkdirSync(join(dir, ".env"));
  for (const args of [["run", "hi"], ["service", "start"]]) {
    const result = await orthrus(args);
    expect([result.code, result.err]).toEqual([1, "Could not read the .env file of the Orthrus folder.\n"]);
  }
}, 30_000);
