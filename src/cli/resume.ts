// Starts a chat, with a new saved session or a saved one (ADR 0004): `mini` or the terminal UI.
import { randomUUID } from "node:crypto";
import type { Stored } from "./chat";
import { findService, pickAgent, type Picked } from "./client";
import { mini } from "./mini";
import { getSession, line, listSessions, NEEDS_SERVICE } from "./sessions";

/** The saved chat to go on with. A number is the exit code, with the reason printed. */
async function load({ service, folder }: Picked, id?: string): Promise<Stored | number> {
  const here = folder ?? null;
  try {
    const wanted = id ?? (await listSessions(service!)).find((session) => session.folder === here)?.id;
    if (!wanted) {
      console.error("There is no saved chat for this folder.");
      return 1;
    }
    const session = await getSession(service!, wanted);
    if (!session) {
      console.error("There is no session with that ID.");
      return 1;
    }
    if (session.folder !== here) {
      console.error(
        session.folder
          ? `This session belongs to ${line(session.folder)}. Start mini there.`
          : "This session was made where file reading is off. Start mini in such a folder.",
      );
      return 1;
    }
    console.error(`Continuing session ${session.id} (${session.turns.length} ${session.turns.length === 1 ? "turn" : "turns"}).`);
    return { session: session.id, turns: session.turns };
  } catch {
    console.error("The saved chat could not be read.");
    return 1;
  }
}

/** The saved turns, asked of whichever service runs now. */
export const reload = (id: string) => async () => {
  const found = await findService();
  if (found.kind !== "running") throw new Error("no service");
  return (await getSession(found.service, id))?.turns ?? [];
};

/** Shows one chat until the user leaves, and returns the exit code. */
export type Ui = (picked: Picked, stored?: Stored) => Promise<number>;

const lineChat: Ui = (picked, stored) => mini(picked.agent, process, stored);

export async function startMini(resume?: { id?: string }, ui: Ui = lineChat): Promise<number> {
  const picked = await pickAgent();
  if (typeof picked === "number") return picked;
  if (!picked.service) {
    if (resume) {
      console.error(`${NEEDS_SERVICE} It is not used here.`);
      return 1;
    }
    console.error("This chat is not saved: the background service is not used.");
    return ui(picked);
  }
  const stored = resume ? await load(picked, resume.id) : { session: randomUUID(), turns: [] };
  if (typeof stored === "number") return stored;
  return ui(picked, { ...stored, reload: reload(stored.session) });
}
