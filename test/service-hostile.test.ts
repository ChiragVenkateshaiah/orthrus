// Failure cases and hostile input for the background service (ADR 0002). Commands run in a copy of
// the project with a temporary state folder, a dummy key and a fake fetch.
import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { FakeModel } from "../src/model/fake";
import type { ModelClient } from "../src/model/types";
import { serve, type Service } from "../src/server/app";
import { prove } from "../src/server/local";
import { MAX_BODY, proof, type Registration } from "../src/server/protocol";
import { readRegistration, removeRegistration, tryLock, writeRegistration } from "../src/server/state";
import { DUMMY_KEY, HELLO, ROOT } from "./support/helpers";

const PRELOAD = join(ROOT, "test", "support", "preload.ts");
const NONCE = "cd".repeat(32);
const KEY = "dummy-from-file";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function temp() {
  const dir = mkdtempSync(join(tmpdir(), "orthrus-hostile-service-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function start(model: ModelClient) {
  const service = serve(model, () => {});
  cleanups.push(() => service.stop());
  return service;
}

function listen(fetch: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
  cleanups.push(() => server.stop(true));
  return server;
}

/** Sends bytes as they are, so that the headers can be anything. Returns the status code. */
function raw(service: Service, head: string[], body = ""): Promise<number> {
  const { promise, resolve } = Promise.withResolvers<number>();
  const socket = connect(Number(new URL(service.url).port), "127.0.0.1");
  let reply = "";
  const done = () => {
    socket.destroy();
    resolve(Number(/^HTTP\/1\.\d (\d{3})/.exec(reply)?.[1] ?? 0));
  };
  socket.on("data", (data) => {
    reply += data;
    if (reply.includes("\r\n")) done();
  });
  socket.on("close", done);
  socket.on("error", done);
  socket.write(`${head.join("\r\n")}\r\n\r\n${body}`);
  return promise;
}

test("Host and Origin tricks are refused on every route, even with the token", async () => {
  const model = new FakeModel([{ type: "done" }]);
  const service = start(model);
  const port = new URL(service.url).port;
  const body = JSON.stringify({ messages: HELLO });
  const head = (path: string, version: string, ...headers: string[]) => [
    `POST ${path} HTTP/${version}`,
    ...headers,
    `authorization: Bearer ${service.token}`,
    `content-length: ${body.length}`,
    "connection: close",
  ];
  const good = `host: 127.0.0.1:${port}`;
  expect(await raw(service, head("/stream", "1.1", good), body)).toBe(200);
  const calls = model.requests.length;
  const hosts = [
    "",
    "127.0.0.1",
    `localhost:${port}`,
    `[::1]:${port}`,
    `127.0.0.1.:${port}`,
    `127.0.0.1:${Number(port) + 1}`,
    `evil.example:${port}`,
    `127.0.0.1:${port}.evil.example`,
    `user@127.0.0.1:${port}`,
  ];
  for (const path of ["/challenge", "/stream", "/stop", "/nope"]) {
    // HTTP/1.0 may leave the header out.
    expect(await raw(service, head(path, "1.0"), body)).not.toBe(200);
    for (const host of hosts) {
      expect(await raw(service, head(path, "1.1", `host: ${host}`), body)).toBeOneOf([400, 403]);
    }
    for (const origin of ["null", "", "http://evil.example", `http://127.0.0.1:${port}`]) {
      expect(await raw(service, head(path, "1.1", good, `origin: ${origin}`), body)).toBe(403);
    }
    // An absolute request target must not stand in for the Host header.
    const absolute = `http://127.0.0.1:${port}${path}`;
    expect(await raw(service, head(absolute, "1.1", "host: evil.example"), body)).not.toBe(200);
  }
  expect(model.requests.length).toBe(calls);
  expect((await fetch(`${service.url}/challenge`, { method: "OPTIONS", headers: { origin: "x" } })).status).toBe(403);
});

test("there is no CORS header, and the token is not read from the URL, body or a cookie", async () => {
  const model = new FakeModel([{ type: "done" }]);
  const service = start(model);
  const t = service.token;
  for (const [path, headers] of [
    [`/stream?token=${t}&authorization=Bearer%20${t}`, {}],
    ["/stream", { cookie: `token=${t}; authorization=Bearer ${t}` }],
    ["/stream", { "x-authorization": `Bearer ${t}` }],
    ["/stream", { authorization: `bearer ${t}` }],
    ["/stream", { authorization: `Bearer ${t.slice(0, -1)}` }],
    ["/stream", { authorization: `Bearer ${t}0` }],
    ["/stream", { authorization: `Basic ${btoa(`x:${t}`)}` }],
  ] as const) {
    const response = await fetch(service.url + path, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages: HELLO }),
    });
    expect(response.status).toBe(401);
    expect([...response.headers.keys()].filter((name) => name.startsWith("access-control"))).toEqual([]);
    expect(await response.text()).not.toContain(t);
  }
  expect(model.requests).toEqual([]);
});

test("each start has a new 32 byte token and listens on 127.0.0.1 only", () => {
  const a = start(new FakeModel([]));
  const b = start(new FakeModel([]));
  expect(a.token).toMatch(/^[0-9a-f]{64}$/);
  expect(a.token).not.toBe(b.token);
  for (const service of [a, b]) {
    const port = Number(new URL(service.url).port).toString(16).toUpperCase().padStart(4, "0");
    const listening = ["/proc/net/tcp", "/proc/net/tcp6"].flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter((part) => part[3] === "0A" && part[1]?.endsWith(`:${port}`))
        .map((part) => part[1]),
    );
    expect(listening).toEqual([`0100007F:${port}`]);
  }
});

test("bad JSON and unexpected shapes get 400, and the model is not called", async () => {
  const model = new FakeModel([{ type: "done" }]);
  const service = start(model);
  const bodies: (string | Uint8Array<ArrayBuffer>)[] = [
    "",
    "null",
    "[]",
    '"x"',
    "{",
    "[".repeat(100_000),
    new Uint8Array([0xff, 0xfe, 0x00]),
    '{"messages":"hi"}',
    '{"messages":[null]}',
    '{"messages":[{"role":"user"}]}',
    '{"messages":[{"role":"user","content":1}]}',
    '{"messages":[{"role":"developer","content":"x"}]}',
    '{"messages":[{"role":"user","content":"x","name":"y"}]}',
    '{"messages":[{"role":"user","content":"x"}],"model":"other"}',
    '{"messages":[{"role":"user","content":"x"}],"__proto__":{"a":1}}',
  ];
  const send = (path: string, body: string | Uint8Array<ArrayBuffer>) =>
    fetch(service.url + path, {
      method: "POST",
      headers: { authorization: `Bearer ${service.token}` },
      body,
    });
  for (const body of bodies) expect((await send("/stream", body)).status).toBe(400);
  for (const nonce of ["", "CD".repeat(32), "cd".repeat(33), `${NONCE}\n`, 1, null]) {
    expect((await send("/challenge", JSON.stringify({ nonce }))).status).toBe(400);
  }
  expect((await send("/challenge", JSON.stringify({ nonce: NONCE, port: 1 }))).status).toBe(400);
  expect(model.requests).toEqual([]);
});

test("a body over the limit is refused, with a length or in chunks, before or after the token", async () => {
  const model = new FakeModel([{ type: "done" }]);
  const service = start(model);
  const big = " ".repeat(MAX_BODY + 1);
  const chunked = () => {
    let sent = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_BODY) return controller.close();
        sent += 1 << 20;
        controller.enqueue(new Uint8Array(1 << 20).fill(32));
      },
    });
  };
  for (const path of ["/challenge", "/stream"]) {
    for (const body of [big, chunked()]) {
      const status = await fetch(service.url + path, {
        method: "POST",
        headers: { authorization: `Bearer ${service.token}` },
        body,
      }).then(
        (response) => response.status,
        () => 413, // The server may close before the whole body is sent.
      );
      expect(status).toBe(413);
    }
  }
  expect(model.requests).toEqual([]);
});

test("a model that throws gives a fixed error, without its text", async () => {
  const service = start({
    async *stream() {
      throw new Error(`Bearer ${DUMMY_KEY}`);
    },
  });
  const response = await fetch(`${service.url}/stream`, {
    method: "POST",
    headers: { authorization: `Bearer ${service.token}` },
    body: JSON.stringify({ messages: HELLO }),
  });
  expect(await response.text()).toBe('{"type":"error","message":"The request failed."}\n');
});

describe("a proof", () => {
  const record = (port: number, token: string): Registration => ({
    url: `http://127.0.0.1:${port}`,
    pid: 1,
    token,
    version: "1",
  });

  test("relayed from the real service on another port fails", async () => {
    const service = start(new FakeModel([]));
    const port = new URL(service.url).port;
    const seen: string[] = [];
    const relay = listen(async (request) => {
      const body = await request.text();
      seen.push(new URL(request.url).pathname, request.headers.get("authorization") ?? "", body);
      return fetch(`${service.url}/challenge`, { method: "POST", body });
    });
    expect(await prove(record(Number(port), service.token))).toBe(true);
    expect(await prove(record(relay.port!, service.token))).toBe(false);
    expect(seen.join()).not.toContain(service.token);
    expect(seen.filter((item) => item.startsWith("/"))).toEqual(["/challenge"]);
  });

  test("that is wrong, missing, redirected or never sent fails", async () => {
    const token = "e".repeat(64);
    const other = listen(() => Response.json({ proof: "0".repeat(64) }));
    let port = 0;
    const answers: (() => Response | Promise<Response>)[] = [
      () => new Response("no"),
      () => Response.json({}),
      () => Response.json({ proof: 1 }),
      () => Response.json({ proof: proof(token, NONCE, port) }), // Another nonce.
      () => new Response(null, { status: 307, headers: { location: `${other.url}challenge` } }),
      () => new Promise<Response>(() => {}),
    ];
    for (const answer of answers) {
      const impostor = listen(answer);
      port = impostor.port!;
      expect(await prove(record(port, token))).toBe(false);
    }
    expect(await prove(record(1, token))).toBe(false);
  }, 10_000);
});

describe("the registration file", () => {
  const value: Registration = { url: "http://127.0.0.1:1234", pid: 5, token: "f".repeat(64), version: "0.1.0" };
  function folder() {
    const dir = join(temp(), "orthrus");
    mkdirSync(dir, { mode: 0o700 });
    writeRegistration(dir, value);
    return dir;
  }

  test("is refused when it or its folder is open to others, or is a link", () => {
    const dir = folder();
    const file = join(dir, "service.json");
    expect(readRegistration(dir).kind).toBe("found");
    for (const mode of [0o640, 0o604, 0o660, 0o666]) {
      chmodSync(file, mode);
      expect(readRegistration(dir).kind).toBe("unsafe");
    }
    chmodSync(file, 0o600);
    for (const mode of [0o750, 0o705, 0o701, 0o720, 0o777]) {
      chmodSync(dir, mode);
      expect(readRegistration(dir).kind).toBe("unsafe");
    }
    chmodSync(dir, 0o700);
    const link = join(temp(), "orthrus");
    symlinkSync(dir, link);
    expect(readRegistration(link).kind).toBe("unsafe");
    const other = folder();
    rmSync(join(other, "service.json"));
    symlinkSync(file, join(other, "service.json"));
    expect(readRegistration(other).kind).toBe("unsafe");
  });

  test("cannot send a client to another host, and a FIFO does not hang the reader", () => {
    const dir = folder();
    const file = join(dir, "service.json");
    for (const url of [
      "http://evil.example:80",
      "http://127.0.0.1.evil.example:80",
      "http://127.0.0.1:80@evil.example",
      "http://127.0.0.1:80/path",
      "https://127.0.0.1:80",
      "http://localhost:80",
    ]) {
      writeFileSync(file, JSON.stringify({ ...value, url }));
      expect(readRegistration(dir).kind).toBe("unsafe");
    }
    for (const bad of [{ version: "\x1b[2J" }, { token: "x" }, { pid: -1 }]) {
      writeFileSync(file, JSON.stringify({ ...value, ...bad }));
      expect(readRegistration(dir).kind).toBe("unsafe");
    }
    rmSync(file);
    expect(Bun.spawnSync(["mkfifo", "-m", "600", file]).exitCode).toBe(0);
    expect(readRegistration(dir).kind).toBe("unsafe");
  });

  test("is removed only by the token that wrote it; the lock has one holder", () => {
    const dir = folder();
    removeRegistration(dir, "0".repeat(64));
    expect(existsSync(join(dir, "service.json"))).toBe(true);
    removeRegistration(dir, value.token);
    expect(existsSync(join(dir, "service.json"))).toBe(false);
    const first = tryLock(dir)!;
    expect(first).toBeDefined();
    const other = `import { tryLock } from ${JSON.stringify(join(ROOT, "src/server/state.ts"))};
process.exit(tryLock(${JSON.stringify(dir)}) ? 0 : 5);`;
    const attempt = () => Bun.spawnSync([process.execPath, "-e", other], { cwd: dir }).exitCode;
    expect(attempt()).toBe(5);
    first.close();
    expect(attempt()).toBe(0);
  });
});

/** Records the model requests and their aborts of a child; `silent` never sends anything. */
const PROBE = `import { appendFileSync } from "node:fs";
const inner = globalThis.fetch;
const note = (text) => appendFileSync(process.env.PROBE_FILE, process.argv[1].split("/").pop() + " " + text + "\\n");
globalThis.fetch = ((input, init) => {
  if (String(input).startsWith("http://127.0.0.1:")) return inner(input, init);
  note("call");
  init?.signal?.addEventListener("abort", () => note("abort"));
  if (process.env.FAKE_MODE !== "silent") return inner(input, init);
  const alive = setInterval(() => {}, 1000);
  return new Promise((_, reject) => init.signal.addEventListener("abort", () => {
    clearInterval(alive);
    reject(new DOMException("aborted", "AbortError"));
  }));
});
`;

/** The service processes that run from `dir`. */
function services(dir: string): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .filter((name) => {
      try {
        return readFileSync(`/proc/${name}/cmdline`, "utf8").includes(join(dir, "src/server/service-main.ts"));
      } catch {
        return false;
      }
    })
    .map(Number);
}

function project() {
  const dir = temp();
  for (const name of ["package.json", "bunfig.toml", "tsconfig.json", "src", "bin"]) {
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, ".env"), `OPENAI_API_KEY=${KEY}\n`);
  writeFileSync(join(dir, "probe.js"), PROBE);
  for (const name of ["src/cli/main.ts", "src/server/service-main.ts"]) {
    const file = join(dir, name);
    writeFileSync(
      file,
      `import ${JSON.stringify(PRELOAD)};\nimport "../../probe.js";\n${readFileSync(file, "utf8")}`,
    );
  }
  const state = join(dir, "state", "orthrus");
  const file = join(state, "service.json");
  const probe = join(dir, "probe.log");
  const environment = (env: Record<string, string>) => ({
    PATH: [dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
    HOME: dir,
    XDG_STATE_HOME: join(dir, "state"),
    HTTPS_PROXY: "http://127.0.0.1:1",
    PROBE_FILE: probe,
    ...env,
  });
  const spawn = (args: string[], env: Record<string, string> = {}, input = "") =>
    Bun.spawn([join(dir, "bin", "orthrus"), ...args], {
      cwd: dir,
      env: environment(env),
      stdin: Buffer.from(input),
      stdout: "pipe",
      stderr: "pipe",
    });
  async function orthrus(args: string[], env: Record<string, string> = {}, input = "") {
    const child = spawn(args, env, input);
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { out, err, code, all: out + err };
  }
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Registration;
  const events = () => (existsSync(probe) ? readFileSync(probe, "utf8").trim().split("\n") : []);
  /** The requests for the model, by the process that made them. */
  const calls = () => events().filter((line) => line.endsWith(" call"));
  // Runs before the folder is removed. Every process found was started by this test.
  cleanups.push(() => {
    for (const pid of services(dir)) process.kill(pid, "SIGKILL");
  });
  return { dir, state, file, read, orthrus, spawn, events, calls };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 300 && !check(); i++) await Bun.sleep(10);
  return check();
}

test("concurrent starts leave exactly one service", async () => {
  const { dir, read, orthrus } = project();
  for (let round = 0; round < 6; round++) {
    const results = await Promise.all([1, 2, 3].map(() => orthrus(["service", "start"])));
    const winners = results.filter((result) => result.code === 0);
    expect(results.map((result) => result.err).join("")).not.toContain("did not start");
    expect(winners.length).toBe(1);
    expect(await until(() => services(dir).length === 1)).toBe(true);
    expect(services(dir)).toEqual([read().pid]);
    expect((await orthrus(["service", "stop"])).code).toBe(0);
    expect(await until(() => services(dir).length === 0)).toBe(true);
  }
}, 60_000);

for (const mode of ["hang", "silent"]) {
  for (const signal of ["SIGINT", "SIGKILL"] as const) {
    test(`a client ended by ${signal} while the model is ${mode} aborts the model's request`, async () => {
      const { orthrus, spawn, events } = project();
      expect((await orthrus(["service", "start"], { FAKE_MODE: mode })).code).toBe(0);
      const child = spawn(["run", "hi"]);
      expect(await until(() => events().includes("service-main.ts call"))).toBe(true);
      await Bun.sleep(100);
      child.kill(signal);
      await child.exited;
      expect(await until(() => events().includes("service-main.ts abort"))).toBe(true);
      expect(events().filter((line) => line.startsWith("main.ts"))).toEqual([]);
      expect((await orthrus(["service", "status"])).code).toBe(0);
    }, 30_000);
  }
}

test("a service that dies during an answer is reported; a signal stop removes the file", async () => {
  const { dir, file, read, orthrus, spawn } = project();
  for (const signal of ["SIGKILL", "SIGTERM"] as const) {
    expect((await orthrus(["service", "start"], { FAKE_MODE: "hang" })).code).toBe(0);
    const child = spawn(["run", "hi"]);
    await child.stdout.getReader().read();
    process.kill(read().pid, signal); // The service this test started.
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stderr).text()).toMatch(/interrupted|was stopped/);
    expect(await until(() => services(dir).length === 0)).toBe(true);
    expect(existsSync(file)).toBe(signal === "SIGKILL");
  }
}, 30_000);

test("a stale file: status and stop send nothing and say so, and mini starts a new service", async () => {
  const { dir, orthrus, read } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  process.kill(read().pid, "SIGKILL"); // The service this test started.
  expect(await until(() => services(dir).length === 0)).toBe(true);
  for (const action of ["status", "stop"]) {
    const result = await orthrus(["service", action]);
    expect([result.code, result.out.startsWith("Not running.")]).toEqual([1, true]);
  }
  const mini = await orthrus(["mini"], {}, "one\n");
  expect([mini.code, mini.out]).toEqual([0, "Hello\n"]);
}, 30_000);

test("with wider permissions nothing is sent to the service", async () => {
  const { state, file, orthrus, calls } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  for (const [path, open, closed] of [
    [state, 0o755, 0o700],
    [file, 0o644, 0o600],
  ] as const) {
    chmodSync(path, open);
    const run = await orthrus(["run", "hi"]);
    expect(run.err).toContain("not safe to use. Calling the model directly.");
    for (const action of ["status", "stop"]) {
      const result = await orthrus(["service", action]);
      expect([result.code, result.err.includes("not safe to use")]).toEqual([1, true]);
    }
    chmodSync(path, closed);
  }
  expect(calls()).toEqual(["main.ts call", "main.ts call"]);
  expect(statSync(state).mode & 0o777).toBe(0o700);
  expect((await orthrus(["service", "stop"])).code).toBe(0);
}, 30_000);

test("an impostor on the registered port gets no token and no prompt from any command", async () => {
  const { dir, state, file, orthrus } = project();
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const seen: string[] = [];
  const impostor = listen(async (request) => {
    seen.push(`${request.method} ${new URL(request.url).pathname}`);
    seen.push(JSON.stringify([...request.headers]), await request.text());
    return Response.json({ proof: "0".repeat(64) });
  });
  const token = "a1".repeat(32);
  writeFileSync(file, JSON.stringify({ url: `http://127.0.0.1:${impostor.port}`, pid: 1, token, version: "1" }), {
    mode: 0o600,
  });
  const results = [
    await orthrus(["run", "private-prompt"]),
    await orthrus(["mini"], {}, "private-prompt\n"),
    await orthrus(["service", "status"]),
    await orthrus(["service", "stop"]),
  ];
  for (const result of results) expect(result.all).not.toContain(token);
  expect(seen.filter((item) => /^(GET|POST) /.test(item)).every((item) => item === "POST /challenge")).toBe(true);
  expect(seen.join()).not.toContain(token);
  expect(seen.join()).not.toContain("private-prompt");
  expect(seen.join()).not.toContain("authorization");
  // A start replaces the impostor's record with a real service.
  expect((await orthrus(["service", "start"])).code).toBe(0);
  expect(services(dir).length).toBe(1);
}, 30_000);

test("proxy variables and verbose fetch: nothing reaches a proxy, and no secret is printed or stored", async () => {
  const { dir, state, read, orthrus, calls } = project();
  let proxied = 0;
  const proxy = listen(() => new Response(`${++proxied}`));
  const url = proxy.url.href;
  const env = {
    HTTP_PROXY: url,
    http_proxy: url,
    ALL_PROXY: url,
    all_proxy: url,
    HTTPS_PROXY: url,
    https_proxy: url,
    BUN_CONFIG_VERBOSE_FETCH: "curl",
  };
  const results = [await orthrus(["service", "start"], env)];
  const { pid, token } = read();
  // The service has no output to log to, and nothing secret on its command line.
  for (const fd of [0, 1, 2]) expect(readlinkSync(`/proc/${pid}/fd/${fd}`)).toBe("/dev/null");
  expect(readFileSync(`/proc/${pid}/cmdline`, "utf8")).not.toMatch(new RegExp(`${token}|${KEY}`));
  expect(readFileSync(`/proc/${pid}/environ`, "utf8")).not.toContain(KEY);
  results.push(await orthrus(["run", "run-only-prompt"], env));
  results.push(await orthrus(["mini"], env, "private-prompt\n"));
  results.push(await orthrus(["service", "status"], env));
  expect(calls()).toEqual(["service-main.ts call", "service-main.ts call"]);
  for (const result of results) {
    expect(result.code).toBe(0);
    expect(result.all).not.toContain(token);
    expect(result.all).not.toContain(KEY);
    expect(result.all).not.toMatch(/private-prompt|run-only-prompt/);
  }
  for (const name of readdirSync(state)) {
    const text = readFileSync(join(state, name), "latin1");
    expect(text).not.toContain(KEY);
    // Only the chat of `mini` is saved (ADR 0004).
    expect(text).not.toContain("run-only-prompt");
    if (name !== "sessions.db") expect(text).not.toContain("private-prompt");
    if (name !== "service.json") expect(text).not.toContain(token);
  }
  expect(readdirSync(state).filter((name) => name !== "service.lock-journal").sort()).toEqual(["service.json", "service.lock", "sessions.db"]);
  results.push(await orthrus(["service", "stop"], env));
  expect(results.at(-1)!.all).not.toContain(token);
  expect(proxied).toBe(0);
}, 30_000);

test("an upstream error that quotes the key is not passed on", async () => {
  const { orthrus } = project();
  expect((await orthrus(["service", "start"], { FAKE_MODE: "401" })).code).toBe(0);
  const run = await orthrus(["run", "hi"]);
  expect([run.code, run.err.includes("(401)")]).toEqual([1, true]);
  expect(run.all).not.toContain(KEY);
}, 30_000);

test("a client of the service does not read .env", async () => {
  const { dir, orthrus } = project();
  expect((await orthrus(["service", "start"])).code).toBe(0);
  // Reading a FIFO that nothing writes to would never return.
  rmSync(join(dir, ".env"));
  expect(Bun.spawnSync(["mkfifo", join(dir, ".env")]).exitCode).toBe(0);
  expect((await orthrus(["run", "hi"])).out).toBe("Hello\n");
  expect((await orthrus(["mini"], {}, "one\n")).out).toBe("Hello\n");
}, 30_000);
