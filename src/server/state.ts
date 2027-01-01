// The service's folder: the registration file and the lock (ADR 0002).
import { Database } from "bun:sqlite";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { registration, type Registration } from "./protocol";

const FILE = "service.json";
const LOCK = "service.lock";

/** Nothing when there is no absolute path, so that the current folder is never used. */
export function stateDir(): string | undefined {
  const xdg = process.env.XDG_STATE_HOME;
  if (xdg && isAbsolute(xdg)) return join(xdg, "orthrus");
  const home = process.env.HOME || homedir();
  return isAbsolute(home) ? join(home, ".local", "state", "orthrus") : undefined;
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Owned by this user and closed to everyone else. */
const isPrivate = (stat: { uid: number; mode: number }) =>
  stat.uid === process.getuid!() && (stat.mode & 0o077) === 0;

export function checkDir(dir: string): "ok" | "missing" | "unsafe" {
  try {
    const stat = lstatSync(dir); // A symbolic link is not a directory here.
    return stat.isDirectory() && isPrivate(stat) ? "ok" : "unsafe";
  } catch (error) {
    return missing(error) ? "missing" : "unsafe";
  }
}

/** Makes the folder if it is not there. An existing folder is checked, never changed. */
export function ensureDir(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    return false;
  }
  return checkDir(dir) === "ok";
}

export type Read =
  | { kind: "none" }
  | { kind: "unsafe" }
  | { kind: "found"; registration: Registration };

export function readRegistration(dir: string): Read {
  const folder = checkDir(dir);
  if (folder !== "ok") return { kind: folder === "missing" ? "none" : "unsafe" };
  let fd: number;
  try {
    fd = openSync(join(dir, FILE), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    return { kind: missing(error) ? "none" : "unsafe" };
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !isPrivate(stat)) return { kind: "unsafe" };
    return { kind: "found", registration: registration.parse(JSON.parse(readFileSync(fd, "utf8"))) };
  } catch {
    return { kind: "unsafe" };
  } finally {
    closeSync(fd);
  }
}

/** A reader sees the old file or the whole new one. */
export function writeRegistration(dir: string, value: Registration): void {
  const temp = join(dir, `${FILE}.${process.pid}.tmp`);
  rmSync(temp, { force: true });
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  renameSync(temp, join(dir, FILE));
}

/** Removes the file only if it is the one with this token. Call it while holding the lock. */
export function removeRegistration(dir: string, token: string): void {
  const read = readRegistration(dir);
  if (read.kind === "found" && read.registration.token === token) {
    rmSync(join(dir, FILE), { force: true });
  }
}

/**
 * An exclusive lock that the system drops when the process ends, also after a crash, so no stale
 * lock can remain. It is a SQLite lock, and it is held until `close()`. Returns nothing when
 * another process holds it. A process must not call this while it already holds the lock.
 */
export function tryLock(dir: string): Database | undefined {
  const path = join(dir, LOCK);
  let db: Database | undefined;
  try {
    closeSync(openSync(path, "a", 0o600));
    db = new Database(path);
    db.run("PRAGMA locking_mode = EXCLUSIVE");
    db.run("BEGIN EXCLUSIVE");
    return db;
  } catch {
    db?.close();
  }
}
