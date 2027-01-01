import { expect, test } from "bun:test";
import { FakeModel } from "../src/model/fake";
import type { ModelEvent } from "../src/model/types";

test("the fake model streams its script in order", async () => {
  const script: ModelEvent[] = [
    { type: "text", text: "Hel" },
    { type: "text", text: "lo" },
    { type: "done" },
  ];
  const model = new FakeModel(script);
  const events: ModelEvent[] = [];
  for await (const event of model.stream([{ role: "user", content: "hi" }])) events.push(event);

  expect(events).toEqual(script);
  expect(model.requests).toEqual([[{ role: "user", content: "hi" }]]);
});

test("the fake model stops when its signal aborts", async () => {
  const model = new FakeModel([{ type: "text", text: "a" }, { type: "done" }]);
  const controller = new AbortController();
  const events: ModelEvent[] = [];
  for await (const event of model.stream([], { signal: controller.signal })) {
    events.push(event);
    controller.abort();
  }
  expect(events).toEqual([{ type: "text", text: "a" }]);
});

test("the fake model keeps the messages as they were at each call", async () => {
  const model = new FakeModel([]);
  const messages = [{ role: "user" as const, content: "one" }];
  await model.stream(messages).next();
  messages.push({ role: "user", content: "two" });
  await model.stream(messages).next();
  expect(model.requests.map((request) => request.length)).toEqual([1, 2]);
});
