// A tool call through the service, and through the commands.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModel } from "../src/model/fake";
import type { ModelEvent } from "../src/model/types";
import { serve } from "../src/server/app";
import { HELLO } from "./support/helpers";
import { project } from "./support/project";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function folder() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "orthrus-tools-")));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "notes.txt"), "FILE-CONTENT-MARK\n");
  return dir;
}

const call: ModelEvent = {
  type: "calls",
  raw: [{ encrypted_content: "RAW-MARK" }],
  calls: [{ id: "c", name: "read_file", arguments: '{"path":"notes.txt","start_line":1}' }],
};

test("the service runs the tool, and no content or raw item reaches the client", async () => {
  const dir = folder();
  const model = new FakeModel([[call], [{ type: "text", text: "done reading" }, { type: "done" }]]);
  const service = serve(model, () => {});
  cleanups.push(() => service.stop());
  const post = (body: object) =>
    fetch(`${service.url}/stream`, {
      method: "POST",
      headers: { authorization: `Bearer ${service.token}` },
      body: JSON.stringify(body),
    });
  const text = await (await post({ messages: HELLO, folder: dir })).text();
  expect(text.trim().split("\n").map((line) => JSON.parse(line).type)).toEqual(["tool", "text", "done"]);
  expect(text).not.toContain("FILE-CONTENT-MARK");
  expect(text).not.toContain("RAW-MARK");
  expect(JSON.stringify(model.requests[1])).toContain("FILE-CONTENT-MARK");
  for (const bad of ["relative", join(dir, "none"), "/", join(dir, "notes.txt")]) {
    expect((await post({ messages: HELLO, folder: bad })).status).toBe(400);
  }
  // A client cannot send tool calls or results of its own.
  for (const role of ["step", "tool"]) {
    expect((await post({ messages: [{ role, content: "x" }] })).status).toBe(400);
  }
  expect(model.requests).toHaveLength(2);
});

test("the commands say which folder can be read, and that it is off in the home folder", async () => {
  const copy = project();
  cleanups.push(copy.cleanup);
  const work = join(copy.dir, "work");
  mkdirSync(work);
  const inside = await copy.orthrus(["run", "hi"], {}, "", work);
  expect(inside.err).toContain(`The model can read files in ${realpathSync(work)}; what it reads goes to OpenAI.`);
  expect(inside.out).toBe("Hello\n");
  const home = await copy.orthrus(["run", "hi"]);
  expect(home.err).toContain("File reading is off in this folder.");
});
