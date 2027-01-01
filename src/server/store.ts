// The saved chats of `mini` (ADR 0004). Only the service opens this file, while it holds its lock.
import { Database } from "bun:sqlite";
import { closeSync, constants, fstatSync, openSync } from "node:fs";
import { join } from "node:path";
import { isPrivate } from "./state";

export const DB_FILE = "sessions.db";
export const dbPath = (dir: string) => join(dir, DB_FILE);

const VERSION = 1;
const SCHEMA = [
  `CREATE TABLE session (
    id TEXT PRIMARY KEY, folder TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE turn (
    session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, user TEXT NOT NULL, answer TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (session_id, position)
  ) STRICT, WITHOUT ROWID`,
  `PRAGMA user_version = ${VERSION}`,
];

export type Summary = { id: string; folder: string | null; updatedAt: number; turns: number; preview: string };
export type Turn = { user: string; answer: string };
export type Session = { id: string; folder: string | null; turns: Turn[] };

export class Store {
  constructor(private readonly db: Database) {}

  /** True when the session holds exactly `after` turns for this folder; 0 means that it is new. */
  matches(id: string, folder: string | null, after: number): boolean {
    const found = this.db.query("SELECT folder FROM session WHERE id = ?").get(id) as {
      folder: string | null;
    } | null;
    if (after === 0) return !found;
    const { turns } = this.db.query("SELECT count(*) AS turns FROM turn WHERE session_id = ?").get(id) as {
      turns: number;
    };
    return found !== null && found.folder === folder && turns === after;
  }

  /** Saves one complete turn. False when the session is not as the client knows it. */
  add(id: string, folder: string | null, after: number, { user, answer }: Turn): boolean {
    return this.db.transaction(() => {
      if (!this.matches(id, folder, after)) return false;
      const now = Date.now();
      this.db.run(
        "INSERT INTO session VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at",
        [id, folder, now, now],
      );
      this.db.run("INSERT INTO turn VALUES (?, ?, ?, ?, ?)", [id, after, user, answer, now]);
      return true;
    }).immediate();
  }

  /** The newest first. */
  list(): Summary[] {
    return this.db
      .query(
        `SELECT s.id, s.folder, s.updated_at AS updatedAt, count(t.position) AS turns,
           (SELECT substr(user, 1, 60) FROM turn WHERE session_id = s.id AND position = 0) AS preview
         FROM session s JOIN turn t ON t.session_id = s.id
         GROUP BY s.id ORDER BY s.updated_at DESC, s.rowid DESC`,
      )
      .all() as Summary[];
  }

  get(id: string): Session | undefined {
    const found = this.db.query("SELECT folder FROM session WHERE id = ?").get(id) as {
      folder: string | null;
    } | null;
    if (!found) return;
    const turns = this.db
      .query("SELECT user, answer FROM turn WHERE session_id = ? ORDER BY position")
      .all(id) as Turn[];
    return { id, folder: found.folder, turns };
  }

  remove(id: string): boolean {
    return this.db.run("DELETE FROM session WHERE id = ?", [id]).changes > 0;
  }

  close() {
    this.db.close();
  }
}

/** Nothing when the file is not safe to use, not a database or of another version. */
export function openStore(dir: string): Store | undefined {
  const path = dbPath(dir);
  let db: Database | undefined;
  try {
    const fd = openSync(path, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || !isPrivate(stat)) return;
    } finally {
      closeSync(fd);
    }
    db = new Database(path);
    const { user_version: version } = db.query("PRAGMA user_version").get() as { user_version: number };
    const { tables } = db.query("SELECT count(*) AS tables FROM sqlite_schema").get() as { tables: number };
    if (version !== VERSION && (version !== 0 || tables !== 0)) {
      db.close();
      return;
    }
    db.run("PRAGMA foreign_keys = ON");
    // Deleted text is overwritten.
    db.run("PRAGMA secure_delete = ON");
    if (version === 0) db.transaction(() => SCHEMA.forEach((statement) => db!.run(statement)))();
    return new Store(db);
  } catch {
    db?.close();
  }
}
