// The `list_files` and `search_files` tools (ADR 0005). They never throw, and their notes are our
// own text.
import { opendirSync, realpathSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { z } from "zod";
import type { ToolSpec } from "../model/types";
import { isProtected } from "./folder";
import { check, Refused, shown, text, type ToolResult } from "./read-file";

export const MAX_ENTRIES = 10_000;
export const MAX_NAMES = 200;
export const MAX_MATCHES = 100;
export const MAX_LINE = 200;
const MAX_MS = 5000;
const SKIPPED = new Set([".git", "node_modules"]);

const path = z.string().min(1).max(4096).describe('Folder or file relative to the project folder; "." for all of it');
const listInput = z.strictObject({ path });
const searchInput = z.strictObject({
  text: z.string().min(1).max(1000).describe("Plain text to find, case-sensitive; not a regular expression"),
  path,
});

function spec(name: string, description: string, input: z.ZodType): ToolSpec {
  const { $schema: _, ...parameters } = z.toJSONSchema(input);
  return { name, description, parameters };
}

export const LIST_FILES = spec("list_files", "List the files and folders under a folder of the project.", listInput);
export const SEARCH_FILES = spec("search_files", "Find the lines of the project's files that hold a text.", searchInput);

export type Limits = { signal?: AbortSignal; entries?: number; ms?: number };

type Found = { path: string; folder: boolean };

/** What a walk left out, for the note. */
type Walk = { stopped?: "entries" | "time"; unread: number };

/**
 * Everything under `start`, the nearest first. Links, protected names and skipped folders are left
 * out. It gives the service time for other work while it walks.
 */
async function* walk(start: string, state: Walk, deadline: number, limits: Limits): AsyncGenerator<Found> {
  const queue = [start];
  let left = limits.entries ?? MAX_ENTRIES;
  for (let next = 0; next < queue.length; next++) {
    const found: Found[] = [];
    try {
      const folder = opendirSync(queue[next]!);
      try {
        for (let entry = folder.readSync(); entry; entry = folder.readSync()) {
          if (left-- <= 0) {
            state.stopped = "entries";
            break;
          }
          const isFolder = entry.isDirectory();
          if (!isFolder && !entry.isFile()) continue;
          if (isFolder && SKIPPED.has(entry.name.toLowerCase())) continue;
          const full = join(queue[next]!, entry.name);
          if (!isProtected(full)) found.push({ path: full, folder: isFolder });
        }
      } finally {
        folder.closeSync();
      }
    } catch {
      state.unread++; // The result says so.
      continue;
    }
    found.sort((a, b) => (a.path < b.path ? -1 : 1));
    for (const item of found) {
      await new Promise(setImmediate);
      if (limits.signal?.aborted) return;
      if (Date.now() > deadline) {
        state.stopped = "time";
        return;
      }
      if (item.folder) queue.push(item.path);
      yield item;
    }
    if (state.stopped) return;
  }
}

/** The folder or file that a call asks for, checked as `read_file` checks it. */
function startOf(root: string, asked: string): string {
  const full = resolve(root, asked);
  check(root, full);
  let followed: string;
  try {
    followed = realpathSync(full);
  } catch {
    throw new Refused("not found");
  }
  check(root, followed);
  return followed;
}

/** One line of a result, whatever a file name holds. */
const name = (root: string, path: string) => relative(root, path).replace(/[\n\r\u2028\u2029]/g, " ");

/** Collects lines within the characters that are left. */
function collector(budget: number) {
  const lines: string[] = [];
  let size = 0;
  return {
    lines,
    /** False when the line does not fit. */
    add(line: string): boolean {
      if (size + line.length + 1 > budget) return false;
      size += line.length + 1;
      lines.push(line);
      return true;
    },
  };
}

const STOPPED = { entries: "stopped at the entry limit", time: "stopped at the time limit" };

function result(target: string, lines: string[], note: string, cut: string[]): ToolResult {
  const why = cut.length ? `, ${cut.join(", ")}` : "";
  const output = [...lines, ...(cut.length ? [`[Not complete: ${cut.join(", ")}.]`] : [])].join("\n");
  return { target, ok: true, note: `${note}${why}`, output: output || note };
}

const failed = (target: string, note: string): ToolResult => ({ target, ok: false, note, output: note });

/** Characters for one call, as for a read. */
const MAX_OUTPUT = 20_000;

export async function listFiles(root: string, args: string, budget: number, limits: Limits = {}): Promise<ToolResult> {
  let parsed: z.infer<typeof listInput>;
  try {
    parsed = listInput.parse(JSON.parse(args));
  } catch {
    return failed("(invalid)", "invalid arguments");
  }
  const target = shown(relative(root, resolve(root, parsed.path)) || ".");
  if (parsed.path.includes("\0")) return failed(target, "invalid arguments");
  if (budget <= 0) return failed(target, "the output limit of this message is reached");
  try {
    const start = startOf(root, parsed.path);
    if (!statSync(start).isDirectory()) return failed(target, "not a folder");
    const out = collector(Math.min(MAX_OUTPUT, budget));
    const state: Walk = { unread: 0 };
    const cut: string[] = [];
    const deadline = Date.now() + (limits.ms ?? MAX_MS);
    for await (const item of walk(start, state, deadline, limits)) {
      if (out.lines.length === MAX_NAMES || !out.add(`${name(root, item.path)}${item.folder ? "/" : ""}`)) {
        cut.push("more names follow");
        break;
      }
    }
    if (state.stopped) cut.push(STOPPED[state.stopped]);
    if (state.unread) cut.push(`${state.unread} folders not read`);
    return result(target, out.lines, `${out.lines.length} names`, cut);
  } catch (error) {
    return failed(target, error instanceof Refused ? error.message : "could not be listed");
  }
}

export async function searchFiles(root: string, args: string, budget: number, limits: Limits = {}): Promise<ToolResult> {
  let parsed: z.infer<typeof searchInput>;
  try {
    parsed = searchInput.parse(JSON.parse(args));
  } catch {
    return failed("(invalid)", "invalid arguments");
  }
  const wanted = parsed.text;
  const target = shown(`"${wanted.slice(0, 60)}" in ${relative(root, resolve(root, parsed.path)) || "."}`);
  if (parsed.path.includes("\0")) return failed(target, "invalid arguments");
  if (budget <= 0) return failed(target, "the output limit of this message is reached");
  try {
    const start = startOf(root, parsed.path);
    const out = collector(Math.min(MAX_OUTPUT, budget));
    const state: Walk = { unread: 0 };
    const cut: string[] = [];
    let files = 0;
    let unsearched = 0;
    const deadline = Date.now() + (limits.ms ?? MAX_MS);
    const one = statSync(start).isDirectory()
      ? walk(start, state, deadline, limits)
      : [{ path: start, folder: false }];
    search: for await (const item of one) {
      if (item.folder) continue;
      let content: string;
      try {
        // Checked again, with every link followed, as for a read.
        content = text(root, item.path).content;
      } catch {
        unsearched++;
        continue;
      }
      files++;
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const at = lines[i]!.indexOf(wanted);
        if (at < 0) continue;
        // A long line is shown around the match.
        const from = at + wanted.length > MAX_LINE ? Math.max(0, at - 50) : 0;
        const part = lines[i]!.slice(from, from + MAX_LINE).replace(/\r/g, "").toWellFormed();
        if (out.lines.length === MAX_MATCHES || !out.add(`${name(root, item.path)}:${i + 1}: ${part}`)) {
          cut.push("more matches follow");
          break search;
        }
      }
    }
    if (state.stopped) cut.push(STOPPED[state.stopped]);
    if (state.unread) cut.push(`${state.unread} folders not read`);
    if (unsearched) cut.push(`${unsearched} files not searched`);
    return result(target, out.lines, `${out.lines.length} matches in ${files} files`, cut);
  } catch (error) {
    return failed(target, error instanceof Refused ? error.message : "could not be searched");
  }
}
