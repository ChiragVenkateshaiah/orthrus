// `orthrus uninstall`: stops the service, then removes its files and the command links that
// `bun link` made. The Orthrus folder, with .env and any Git work, is never removed.
import { lstatSync, readdirSync, realpathSync, rmdirSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { homeDir, ROOT } from "../paths";
import { checkDir, stateDir, tryLock } from "../server/state";
import { DB_FILE } from "../server/store";
import { clean } from "../text";
import { findService } from "./client";
import { service } from "./service";

/** The files that the service makes, the saved chats among them. Nothing else in its folder is removed. */
const SERVICE_FILE = /^(service\.json|service\.json\.\d+\.tmp|service\.lock|service\.lock-journal|service\.disabled|sessions\.db|sessions\.db-journal)$/;

const shown = (path: string) => clean(path).replaceAll("\n", "");

function serviceFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => SERVICE_FILE.test(name))
    .sort();
}

/** A symbolic link that leads to `target`. Anything else is not ours to remove. */
function leadsTo(link: string, target: string): boolean {
  try {
    return lstatSync(link).isSymbolicLink() && realpathSync(link) === realpathSync(target);
  } catch {
    return false;
  }
}

export type Link = { link: string; target: string };

/** The links of `bun link` that lead to this Orthrus folder, the command first. */
export function commandLinks(): Link[] {
  const set = (name: string) => {
    const value = process.env[name];
    return value && isAbsolute(value) ? value : undefined;
  };
  const home = homeDir();
  const bun = set("BUN_INSTALL") ?? (home && join(home, ".bun"));
  const bin = set("BUN_INSTALL_BIN") ?? (bun && join(bun, "bin"));
  const global = set("BUN_INSTALL_GLOBAL_DIR") ?? (bun && join(bun, "install", "global"));
  const links: Link[] = [];
  if (bin) links.push({ link: join(bin, "orthrus"), target: join(ROOT, "bin", "orthrus") });
  if (global) links.push({ link: join(global, "node_modules", "orthrus"), target: ROOT });
  return links.filter(({ link, target }) => leadsTo(link, target));
}

/** Anything but a clear yes, also Ctrl-C and the end of input, is no. */
async function confirm(): Promise<boolean> {
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise<string>((resolve) => {
    lines.on("close", () => resolve(""));
    lines.on("SIGINT", () => lines.close());
    lines.question("Continue? [y/N] ", resolve);
  });
  lines.close();
  return /^y(es)?$/i.test(answer.trim());
}

/** Stops the service and removes its files. False, with the reason printed, if that is not safe. */
async function removeService(dir: string): Promise<boolean> {
  if ((await findService()).kind === "running" && (await service.stop()) !== 0) return false;
  // Holding the lock means that no service runs, and none can start in this folder.
  const lock = tryLock(dir);
  if (!lock) {
    console.error("A process still holds the service lock. End it by hand, then run this again.");
    return false;
  }
  try {
    for (const name of serviceFiles(dir)) rmSync(join(dir, name), { force: true });
  } finally {
    lock.close();
  }
  try {
    rmdirSync(dir);
    console.log(`Removed ${shown(dir)}`);
  } catch {
    console.log(`Removed the service files. Kept ${shown(dir)}, which holds other files.`);
  }
  return true;
}

function byHand(): string {
  const quoted = `'${shown(ROOT).replaceAll("'", `'\\''`)}'`;
  return `To remove the rest by hand:
  1. Save your own work: run git status in ${quoted} and push what you want to keep.
  2. Copy your .env file if you need the key again.
  3. Delete the folder: rm -rf ${quoted}
  4. If the key is no longer used, revoke it in your OpenAI account.`;
}

export async function uninstall(options: { dryRun: boolean; force: boolean }): Promise<number> {
  const dir = stateDir();
  const folder = dir ? checkDir(dir) : "missing";
  const links = commandLinks();

  console.log("This removes:");
  if (folder === "ok") {
    const found = await findService();
    if (found.kind === "running") {
      console.log(`  the running background service (process ${found.service.pid})`);
    }
    for (const name of serviceFiles(dir!)) console.log(`  ${shown(join(dir!, name))}`);
    console.log(`  ${shown(dir!)}, if it is then empty`);
    if (serviceFiles(dir!).includes(DB_FILE)) console.log(`This deletes your saved chats, which are in ${DB_FILE}.`);
  }
  for (const { link } of links) console.log(`  ${shown(link)} (command link)`);
  if (folder !== "ok" && !links.length) console.log("  nothing");
  if (folder === "unsafe") {
    console.log(`Left alone, because it is not safe to use: ${shown(dir!)}. Check it by hand.`);
    console.log("A service may still be running; if so, end it by hand.");
  }
  if (!links.length) console.log("No command link to this Orthrus folder was found.");
  console.log(`This keeps: ${shown(ROOT)}, with .env and your Git work.`);

  if (options.dryRun) {
    console.log("Dry run: nothing was changed.");
    return 0;
  }
  if (!options.force) {
    if (!process.stdin.isTTY) {
      console.error("This is not a terminal, so I cannot ask. Add --force to uninstall.");
      return 1;
    }
    if (!(await confirm())) {
      console.error("Nothing was changed.");
      return 1;
    }
  }

  // Looked at again: a service can have started while the question was open.
  const now = dir ? checkDir(dir) : "missing";
  if (now === "unsafe" && folder !== "unsafe") {
    console.error("The service folder is no longer safe to use. Nothing was removed.");
    return 1;
  }
  if (now === "ok" && !(await removeService(dir!))) {
    console.error("Uninstall stopped. The command link was not removed.");
    return 1;
  }
  // Each is checked again just before it goes. The first leads through the second.
  for (const { link, target } of links) {
    if (!leadsTo(link, target)) {
      console.log(`Left alone, because it changed: ${shown(link)}`);
      continue;
    }
    rmSync(link, { force: true });
    console.log(`Removed ${shown(link)}`);
  }
  console.log(`\n${byHand()}`);
  return 0;
}
