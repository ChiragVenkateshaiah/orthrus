// Which code this is, so that a client can see that a running service is older (ADR 0002).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import { ROOT } from "../paths";

/** The package version and a digest of the source files, the packages and the Bun settings. */
export function codeVersion(): string {
  const source = readdirSync(join(ROOT, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(ROOT.length + 1))
    .sort();
  const hash = createHash("sha256");
  for (const name of ["package.json", "bun.lock", "bunfig.toml", "tsconfig.json", ...source]) {
    let content: Buffer;
    try {
      content = readFileSync(join(ROOT, name));
    } catch {
      continue;
    }
    hash.update(`${name}\0${content.length}\0`).update(content);
  }
  return `${version}+${hash.digest("hex").slice(0, 16)}`;
}
