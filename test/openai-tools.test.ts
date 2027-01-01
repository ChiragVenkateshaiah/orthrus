// Tool calls in the OpenAI adapter, with a fake fetch.
import { expect, test } from "bun:test";
import { OpenAIModel } from "../src/model/openai";
import type { ModelEvent, ModelInput, ToolSpec } from "../src/model/types";
import { completed, delta, DUMMY_KEY, HELLO, recorder, reply, sse } from "./support/helpers";

const TOOL: ToolSpec = { name: "read_file", description: "Read.", parameters: { type: "object" } };
const reasoning = { type: "reasoning", id: "r1", summary: [], encrypted_content: "opaque" };
const message = { type: "message", id: "m1", role: "assistant", phase: "commentary", content: [] };
const call = { type: "function_call", id: "f1", call_id: "c1", name: "read_file", arguments: "{}" };
const done = (output_index: number, item: object) => ({ type: "response.output_item.done", output_index, item });

async function run(events: object[], input: ModelInput[] = HELLO, tools: ToolSpec[] | null = [TOOL]) {
  const { calls, fetch } = recorder(() => reply(sse(events)));
  const model = new OpenAIModel({ apiKey: DUMMY_KEY, fetch });
  const out: ModelEvent[] = [];
  for await (const event of model.stream(input, { tools: tools ?? undefined })) out.push(event);
  return { out, body: JSON.parse(String(calls[0]!.init.body)) };
}

test("the request offers the tools, strictly and one call at a time", async () => {
  const { body } = await run([completed]);
  expect(body.tools).toEqual([{ type: "function", strict: true, ...TOOL }]);
  expect([body.parallel_tool_calls, body.store]).toEqual([false, false]);
  expect(body.include).toEqual(["reasoning.encrypted_content"]);
});

test("without tools, no tool field is sent", async () => {
  const { body } = await run([completed], HELLO, null);
  for (const field of ["tools", "parallel_tool_calls", "include"]) expect(body).not.toHaveProperty(field);
});

test("a call is reported with the finished items in order, and they go back unchanged", async () => {
  const { out } = await run([
    { type: "response.output_item.added", output_index: 0, item: { ...reasoning, encrypted_content: "part" } },
    done(2, call),
    done(0, reasoning),
    done(1, message),
    completed,
  ]);
  expect(out).toEqual([
    {
      type: "calls",
      calls: [{ id: "c1", name: "read_file", arguments: "{}" }],
      raw: [reasoning, message, call],
      usage: { inputTokens: 3, outputTokens: 2 },
    },
  ]);
  const raw = (out[0] as { raw: unknown[] }).raw;
  const { body } = await run([completed], [...HELLO, { role: "step", raw }, { role: "tool", callId: "c1", output: "x" }]);
  expect(body.input).toEqual([...HELLO, reasoning, message, call, { type: "function_call_output", call_id: "c1", output: "x" }]);
});

test("a finished item without a call is a normal answer", async () => {
  const { out } = await run([delta("hi"), done(0, message), completed]);
  expect(out.at(-1)!.type).toBe("done");
});

test("a call in an incomplete or failed response is not run", async () => {
  for (const end of [{ type: "response.incomplete", response: {} }, { type: "response.failed", response: {} }]) {
    const { out } = await run([done(0, call), end]);
    expect(out.map((event) => event.type)).toEqual(["error"]);
  }
});
