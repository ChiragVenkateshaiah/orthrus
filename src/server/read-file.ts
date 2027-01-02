// The `read_file` tool (ADR 0003). It never throws, and its notes are our own text.
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { z } from "zod";
import type { ToolSpec } from "../model/types";
import { inside, isProtected } from "./folder";

export const MAX_FILE = 1024 * 1024;
export const MAX_READ = 20_000;

const input = z.strictObject({
  path: z.string().min(1).max(4096).describe("Path of the file, relative to the project folder"),
  start_line: z.number().int().min(1).describe("1 for the start of the file"),
});

const { $schema: _, ...parameters } = z.toJSONSchema(input);

export const READ_FILE: ToolSpec = {
  name: "read_file",
  description: "Read a text file in the user's project folder.",
  parameters,
};

export type ToolResult = { target: string; ok: boolean; note: string; output: string };

export class Refused extends Error {}

const OUTSIDE = "refused: outside the project folder";
const PROTECTED = "refused: protected file";

export function check(root: string, path: string) {
  if (!inside(root, path)) throw new Refused(OUTSIDE);
  if (isProtected(path)) throw new Refused(PROTECTED);
}

const SHOWN = 200;

/**
 * A path as the user is shown it: one line, no character that is invisible or changes the order of
 * the text, and its end, which names the file, when it is long.
 */
export function shown(path: string): string {
  const line = path.replace(/[\n\t\u2028\u2029]/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "");
  return (line.length > SHOWN ? `...${line.slice(-SHOWN)}` : line).toWellFormed();
}

/** The text of a file in `root`, with every link followed before the checks, and where it is. */
export function text(root: string, path: string): { content: string; file: string } {
  const asked = resolve(root, path);
  check(root, asked);
  let followed: string;
  try {
    followed = realpathSync(asked);
  } catch {
    throw new Refused("not found");
  }
  check(root, followed);
  // No link at the last step, and no wait on a pipe.
  const fd = openSync(followed, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Refused("not a regular file");
    if (stat.size > MAX_FILE) throw new Refused("too large");
    // The file can grow while it is read.
    const buffer = Buffer.alloc(MAX_FILE + 1);
    let length = 0;
    for (let got = 1; got && length < buffer.length; length += got) {
      got = readSync(fd, buffer, length, buffer.length - length, null);
    }
    if (length > MAX_FILE) throw new Refused("too large");
    const bytes = buffer.subarray(0, length);
    if (bytes.includes(0)) throw new Refused("not text");
    try {
      return { content: new TextDecoder("utf-8", { fatal: true }).decode(bytes), file: followed };
    } catch {
      throw new Refused("not text");
    }
  } finally {
    closeSync(fd);
  }
}

/** Whole lines from `start`, within `limit` characters. */
function page(content: string, start: number, limit: number) {
  const lines = content.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const total = lines.length;
  if (start > Math.max(total, 1)) throw new Refused("start_line is after the end");
  let output = "";
  let end = start - 1;
  let cut = false;
  while (end < total) {
    const line = `${lines[end]}\n`;
    if (output.length + line.length > limit) {
      if (!output) {
        output = `${line.slice(0, limit).toWellFormed()}\n[This line was cut.]\n`;
        cut = true;
        end++;
      }
      break;
    }
    output += line;
    end++;
  }
  if (end < total) output += `[More text follows. Use start_line ${end + 1}.]`;
  const note = total ? `lines ${start} to ${end} of ${total}${cut ? ", cut" : ""}` : "empty file";
  return { note, output };
}

/** Runs one call. `args` is what the model sent, and `budget` the characters still allowed. */
export function readFile(root: string, args: string, budget: number): ToolResult {
  const failed = (target: string, note: string) => ({ target, ok: false, note, output: note });
  let parsed: z.infer<typeof input>;
  try {
    parsed = input.parse(JSON.parse(args));
  } catch {
    return failed("(invalid)", "invalid arguments");
  }
  // What was asked for, without padding such as `./`.
  const target = shown(relative(root, resolve(root, parsed.path)) || ".");
  if (parsed.path.includes("\0")) return failed(target, "invalid arguments");
  if (budget <= 0) return failed(target, "the output limit of this message is reached");
  try {
    const { content, file } = text(root, parsed.path);
    // The file that was read, which a link can name differently.
    return { target: shown(relative(root, file)), ok: true, ...page(content, parsed.start_line, Math.min(MAX_READ, budget)) };
  } catch (error) {
    // The system's message would name the full path.
    return failed(target, error instanceof Refused ? error.message : "could not be read");
  }
}
