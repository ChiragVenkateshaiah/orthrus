// The agent loop with a scripted model.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModel } from "../src/model/fake";
import type { AgentEvent, ModelClient, ModelEvent } from "../src/model/types";
import { LIMIT, LocalAgent, MAX_REQUESTS, SYSTEM } from "../src/server/agent";
import { HELLO } from "./support/helpers";

let root: string;
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "orthrus-agent-")));
  writeFileSync(join(root, "a.txt"), "FILE-TEXT\n");
  writeFileSync(join(root, "big.txt"), `${"z".repeat(99)}\n`.repeat(200));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const usage = { inputTokens: 2, outputTokens: 1 };
const calls = (...files: string[]): ModelEvent => ({
  type: "calls",
  raw: [{ mark: files.join() }],
  usage,
  calls: files.map((path, i) => ({ id: `c${i}`, name: "read_file", arguments: JSON.stringify({ path, start_line: 1 }) })),
});
const done: ModelEvent = { type: "done", usage };
const answer: ModelEvent[] = [{ type: "text", text: "ok" }, done];

async function collect(agent: LocalAgent, signal?: AbortSignal) {
  const events: AgentEvent[] = [];
  for await (const event of agent.stream(HELLO, { signal })) events.push(event);
  return events;
}

test("a read, then the answer: the call, its result and the usage of both requests", async () => {
  const model = new FakeModel([[calls("a.txt")], answer]);
  expect(await collect(new LocalAgent(model, root))).toEqual([
    { type: "tool", name: "read_file", target: "a.txt", ok: true, note: "lines 1 to 1 of 1" },
    { type: "text", text: "ok" },
    { type: "done", usage: { inputTokens: 4, outputTokens: 2 } },
  ]);
  expect(model.requests[0]).toEqual([{ role: "system", content: SYSTEM }, ...HELLO]);
  expect(model.requests[1]!.slice(2)).toEqual([
    { role: "step", raw: [{ mark: "a.txt" }] },
    { role: "tool", callId: "c0", output: "FILE-TEXT\n" },
  ]);
  expect(model.tools.map((tools) => tools?.[0]?.name)).toEqual(["read_file", "read_file"]);
});

test("without a folder there are no tools, and a call that comes anyway reads nothing", async () => {
  const model = new FakeModel([[calls("a.txt")], answer]);
  const events = await collect(new LocalAgent(model));
  expect(events[0]).toEqual({ type: "tool", name: "unknown", target: "", ok: false, note: "unknown tool" });
  expect(model.requests[0]).toEqual(HELLO);
  expect(model.tools[0]).toBeUndefined();
  expect(JSON.stringify(model.requests)).not.toContain("FILE-TEXT");
});

test("the model can list and search, and then read", async () => {
  const call = (name: string, args: object): ModelEvent => ({
    type: "calls",
    raw: [],
    calls: [{ id: name, name, arguments: JSON.stringify(args) }],
  });
  const model = new FakeModel([[call("list_files", { path: "." })], [call("search_files", { text: "FILE", path: "." })], answer]);
  const events = await collect(new LocalAgent(model, root));
  expect(events.filter((event) => event.type === "tool").map((event) => [event.name, event.ok])).toEqual([
    ["list_files", true],
    ["search_files", true],
  ]);
  expect(model.requests[2]!.at(-1)).toMatchObject({ role: "tool", output: "a.txt:1: FILE-TEXT" });
  expect(model.tools[0]!.map((tool) => tool.name)).toEqual(["read_file", "list_files", "search_files"]);
});

test("the loop stops at its limit of requests", async () => {
  const model = new FakeModel([calls("a.txt")]);
  const events = await collect(new LocalAgent(model, root));
  expect(model.requests).toHaveLength(MAX_REQUESTS);
  expect(events).toHaveLength(MAX_REQUESTS);
  // The tokens of all ten paid requests are reported.
  expect(events.at(-1)).toEqual({ type: "error", message: LIMIT, usage: { inputTokens: 20, outputTokens: 10 } });
});

test("the tool output of one message is limited", async () => {
  const model = new FakeModel([[calls("big.txt", "big.txt", "big.txt", "big.txt", "big.txt", "big.txt")], answer]);
  const events = await collect(new LocalAgent(model, root));
  const outputs = model.requests[1]!.filter((item) => item.role === "tool");
  expect(outputs).toHaveLength(6);
  expect(outputs.reduce((sum, item) => sum + item.output.length, 0)).toBeLessThan(101_000);
  expect(events.filter((event) => event.type === "tool").at(-1)).toMatchObject({
    ok: false,
    note: "the output limit of this message is reached",
  });
});

test("an abort ends the loop with no event, during text and between requests", async () => {
  for (const script of [answer, [calls("a.txt")]]) {
    const model = new FakeModel([script, answer]);
    const controller = new AbortController();
    const events: AgentEvent[] = [];
    for await (const event of new LocalAgent(model, root).stream(HELLO, { signal: controller.signal })) {
      events.push(event);
      controller.abort();
    }
    expect(events).toHaveLength(1);
    expect(model.requests).toHaveLength(1);
  }
});

test("a stream with no end is an error, and a model that throws is not caught here", async () => {
  const early = await collect(new LocalAgent(new FakeModel([{ type: "text", text: "a" }]), root));
  expect(early.at(-1)).toMatchObject({ type: "error" });
  const model: ModelClient = {
    stream: () => {
      throw new Error("boom");
    },
  };
  await expect(collect(new LocalAgent(model))).rejects.toThrow("boom");
});
