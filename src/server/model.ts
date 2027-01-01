import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { OpenAIModel } from "../model/openai";
import type { ModelClient } from "../model/types";

export const NO_KEY =
  "OPENAI_API_KEY is not set. Set it in your shell or in the .env file of the Orthrus folder.";

export const UNREADABLE_ENV = "Could not read the .env file of the Orthrus folder.";

/** The .env file of Orthrus itself, wherever the command was started. */
const ENV_FILE = join(import.meta.dir, "..", "..", ".env");

/**
 * A value set in the shell wins. From the file only the key is read, and it is not put into the
 * environment.
 * Throws when the file is there and cannot be read.
 */
function readKey(): string | undefined {
  const shell = process.env.OPENAI_API_KEY;
  if (shell !== undefined) return shell;
  try {
    return parseEnv(readFileSync(ENV_FILE, "utf8")).OPENAI_API_KEY;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/**
 * The model for the service, or for a direct call. Reports why and returns nothing when it cannot
 * be set up. This is the only code that reads the key.
 */
export function createModel(report: (message: string) => void = console.error): ModelClient | undefined {
  let apiKey: string | undefined;
  try {
    apiKey = readKey()?.trim();
  } catch {
    report(UNREADABLE_ENV);
    return;
  }
  if (!apiKey) {
    report(NO_KEY);
    return;
  }
  try {
    return new OpenAIModel({ apiKey });
  } catch {
    report("Could not set up the OpenAI client.");
  }
}
