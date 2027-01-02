// Which folder and which files a tool may read (ADR 0003).
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { homeDir } from "../paths";
import { stateDir } from "./state";

const FOLDERS = new Set([".git", ".ssh", ".aws", ".azure", ".gcloud", ".gnupg", ".kube", ".docker"]);
const FILES = new Set([
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".pgpass",
  ".git-credentials",
  ".htpasswd",
  "credentials",
  "credentials.json",
]);
const SECRET =
  /^\.env(?!\.example$)|\.env$|\.(pem|key|p12|pfx|jks|keystore|kdbx|tfstate|tfvars)$|\.tfstate\.|^id_(rsa|dsa|ecdsa|ed25519)/;

/** Folders under `.config` that hold login tokens (ADR 0005). */
const CONFIG = new Set(["gcloud", "gh"]);

/** True when `path` is `root` or lies in it. Both are absolute. */
export function inside(root: string, path: string): boolean {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

function real(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

/** True when a name on the way to `path` is never read, or the path is in our state folder. */
export function isProtected(path: string): boolean {
  const names = resolve(path).toLowerCase().split(sep);
  if (names.some((name) => FOLDERS.has(name) || FILES.has(name) || SECRET.test(name))) return true;
  if (names.some((name, i) => name === ".config" && CONFIG.has(names[i + 1] ?? ""))) return true;
  const state = stateDir();
  if (!state) return false;
  const followed = real(state);
  return inside(state, path) || (followed !== undefined && inside(followed, path));
}

/** The folder that tools may read, as a real path. Nothing when tools are off there. */
export function projectFolder(path: string): string | undefined {
  if (!isAbsolute(path)) return;
  const folder = real(path);
  const home = homeDir();
  const realHome = home && real(home);
  // Without a home folder, "not above it" cannot be checked.
  if (!folder || !realHome) return;
  try {
    if (!statSync(folder).isDirectory()) return;
  } catch {
    return;
  }
  if (inside(folder, realHome) || isProtected(folder)) return;
  return folder;
}

export function currentFolder(): string | undefined {
  try {
    return projectFolder(process.cwd());
  } catch {
    return undefined; // The folder was removed.
  }
}
