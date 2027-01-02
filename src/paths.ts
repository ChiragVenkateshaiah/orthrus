// Where Orthrus and its files are on this machine.
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/** The Orthrus folder. */
export const ROOT = join(import.meta.dir, "..");

/** The .env file of Orthrus itself, wherever the command was started. */
export const ENV_FILE = join(ROOT, ".env");

/** Nothing when there is no absolute path, so that the current folder is never used. */
export function homeDir(): string | undefined {
  const home = process.env.HOME || homedir();
  return isAbsolute(home) ? home : undefined;
}
