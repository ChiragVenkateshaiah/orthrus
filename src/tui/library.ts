// The saved chats of the current folder, as the chat screen uses them (ADR 0004).
import { randomUUID } from "node:crypto";
import type { Stored } from "../cli/chat";
import { findService, type Picked } from "../cli/client";
import { deleteSession, getSession, line, listSessions } from "../cli/sessions";
import { reload } from "../cli/resume";

export type Saved = { id: string; when: string; turns: number; preview: string };

export type Library = {
  /** A new chat, saved from its first answer. */
  fresh(): Stored;
  /** The newest first. */
  list(): Promise<Saved[]>;
  /** Nothing when the chat is gone or belongs to another folder. */
  open(id: string): Promise<Stored | undefined>;
  remove(id: string): Promise<void>;
};

/** The service that runs now, which has just proven itself. */
async function running() {
  const found = await findService();
  if (found.kind !== "running") throw new Error("no service");
  return found.service;
}

/** Nothing for a direct call, which saves no chat. */
export function library({ service, folder }: Picked): Library | undefined {
  if (!service) return;
  const here = folder ?? null;
  const stored = (session: string, turns: Stored["turns"]): Stored => ({ session, turns, reload: reload(session) });
  return {
    fresh: () => stored(randomUUID(), []),
    async list() {
      const all = await listSessions(await running());
      return all
        .filter((session) => session.folder === here)
        .map(({ id, updatedAt, turns, preview }) => ({
          id,
          when: new Date(updatedAt).toISOString().slice(0, 16).replace("T", " "),
          turns,
          preview: line(preview),
        }));
    },
    async open(id) {
      const session = await getSession(await running(), id);
      return session && session.folder === here ? stored(session.id, session.turns) : undefined;
    },
    async remove(id) {
      await deleteSession(await running(), id);
    },
  };
}
