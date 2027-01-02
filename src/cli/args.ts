import { PATH_NAMES, type PathName } from "./debug";

export type Command =
  | { name: "help" }
  | { name: "version" }
  | { name: "run"; message: string }
  | { name: "mini"; resume?: { id?: string } }
  | { name: "sessions"; action: "list" }
  | { name: "sessions"; action: "delete"; id: string }
  | { name: "service"; action: "start" | "status" | "stop" | "disable" | "enable" }
  | { name: "paths"; which?: PathName }
  | { name: "uninstall"; dryRun: boolean; force: boolean }
  | { name: "error"; message: string };

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Reads the arguments after the program name. An error never quotes an argument, because one can
 * hold a key or terminal control characters.
 */
export function parse(args: string[]): Command {
  const words: string[] = [];
  let help = args.length === 0;
  let version = false;
  let options = true;
  let dryRun = false;
  let force = false;
  let resume = false;
  for (const arg of args) {
    if (!options || arg === "-" || !arg.startsWith("-")) words.push(arg);
    else if (arg === "--") options = false;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--version" || arg === "-v") version = true;
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--continue" || arg === "-c") resume = true;
    else if (arg === "--force" || arg === "-f") force = true;
    else return { name: "error", message: "Unknown option." };
  }
  if (help) return { name: "help" };
  if (version) return { name: "version" };
  const [command, ...rest] = words;
  if (resume && command !== "mini") return { name: "error", message: "Unknown option." };
  if (command === "uninstall") {
    return rest.length
      ? { name: "error", message: "uninstall takes only --dry-run and --force." }
      : { name: "uninstall", dryRun, force };
  }
  if (dryRun || force) return { name: "error", message: "Unknown option." };
  if (command === "mini") {
    const [id, ...extra] = rest;
    if (!resume) return rest.length ? { name: "error", message: "mini takes no arguments." } : { name: "mini" };
    if (extra.length || (id !== undefined && !SESSION_ID.test(id))) {
      return { name: "error", message: "--continue takes one session ID at most." };
    }
    return { name: "mini", resume: { id } };
  }
  if (command === "sessions") {
    const [action, id, ...extra] = rest;
    if (action === "list" && id === undefined) return { name: "sessions", action };
    if (action === "delete" && id !== undefined && SESSION_ID.test(id) && !extra.length) {
      return { name: "sessions", action, id };
    }
    return { name: "error", message: "sessions takes list, or delete with a session ID." };
  }
  if (command === "service") {
    const [action, ...extra] = rest;
    if (!extra.length && (action === "start" || action === "status" || action === "stop")) {
      return { name: "service", action };
    }
    const setting = rest.join(" ");
    if (setting === "set disabled true") return { name: "service", action: "disable" };
    if (setting === "set disabled false" || setting === "unset disabled") {
      return { name: "service", action: "enable" };
    }
    return {
      name: "error",
      message: "service takes start, status, stop, set disabled true or unset disabled.",
    };
  }
  if (command === "debug") {
    const [what, which, ...extra] = rest;
    const known = PATH_NAMES.find((name) => name === which);
    if (what === "paths" && !extra.length && (which === undefined || known)) {
      return { name: "paths", which: known };
    }
    return { name: "error", message: `debug takes paths [${PATH_NAMES.join("|")}].` };
  }
  if (command !== "run") {
    return { name: "error", message: command === undefined ? "No command." : "Unknown command." };
  }
  const message = rest.join(" ").trim();
  return message ? { name: "run", message } : { name: "error", message: "No message." };
}
