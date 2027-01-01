export type Command =
  | { name: "help" }
  | { name: "version" }
  | { name: "run"; message: string }
  | { name: "mini" }
  | { name: "service"; action: "start" | "status" | "stop" }
  | { name: "error"; message: string };

/**
 * Reads the arguments after the program name. An error never quotes an argument, because one can
 * hold a key or terminal control characters.
 */
export function parse(args: string[]): Command {
  const words: string[] = [];
  let help = args.length === 0;
  let version = false;
  let options = true;
  for (const arg of args) {
    if (!options || arg === "-" || !arg.startsWith("-")) words.push(arg);
    else if (arg === "--") options = false;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--version" || arg === "-v") version = true;
    else return { name: "error", message: "Unknown option." };
  }
  if (help) return { name: "help" };
  if (version) return { name: "version" };
  const [command, ...rest] = words;
  if (command === "mini") {
    return rest.length ? { name: "error", message: "mini takes no arguments." } : { name: "mini" };
  }
  if (command === "service") {
    const [action, ...extra] = rest;
    if (!extra.length && (action === "start" || action === "status" || action === "stop")) {
      return { name: "service", action };
    }
    return { name: "error", message: "service takes start, status or stop." };
  }
  if (command !== "run") {
    return { name: "error", message: command === undefined ? "No command." : "Unknown command." };
  }
  const message = rest.join(" ").trim();
  return message ? { name: "run", message } : { name: "error", message: "No message." };
}
