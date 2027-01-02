// The saved chats, as clients of the service see them: `orthrus sessions` and `mini --continue`.
import type { z } from "zod";
import { localFetch } from "../server/local";
import { sessionList, sessionReply, type Registration } from "../server/protocol";
import { clean } from "../text";
import { ensureService } from "./auto";
import { findService } from "./client";

const SHOWN = 50;
export const NEEDS_SERVICE = "Saved chats need the background service.";

/** Stored text on one line. */
export const line = (text: string) => clean(text).replace(/[\n\t\u2028\u2029]/g, " ");

/** A request to a service that has just proven itself. */
async function call<T>(service: Registration, method: string, path: string, schema: z.ZodType<T>) {
  const response = await localFetch(`${service.url}${path}`, {
    method,
    headers: { authorization: `Bearer ${service.token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("refused");
  return schema.parse(await response.json());
}

export const listSessions = async (service: Registration) =>
  (await call(service, "GET", "/sessions", sessionList))!.sessions;

export const getSession = (service: Registration, id: string) =>
  call(service, "GET", `/sessions/${id}`, sessionReply);

/** False when there is no session with that ID. */
export const deleteSession = async (service: Registration, id: string) =>
  (await call(service, "DELETE", `/sessions/${id}`, sessionReply.pick({ id: true }))) !== undefined;

/** The service for a session command, started if needed. A number is the exit code. */
async function service(): Promise<Registration | number> {
  const ensured = await ensureService();
  if (ensured.kind === "interrupted") return ensured.code;
  if (ensured.kind === "service") return ensured.service;
  // Also one that was started by hand while automatic use is off.
  const found = await findService();
  if (found.kind === "running") return found.service;
  console.error(`${NEEDS_SERVICE} Start it with: orthrus service start`);
  return 1;
}

export async function sessions(action: "list" | "delete", id?: string): Promise<number> {
  const running = await service();
  if (typeof running === "number") return running;
  try {
    if (action === "delete") {
      if (!(await deleteSession(running, id!))) {
        console.error("There is no session with that ID.");
        return 1;
      }
      console.log(`Deleted session ${id}.`);
      return 0;
    }
    const all = await listSessions(running);
    if (!all.length) console.log("No saved chats.");
    for (const { id, folder, updatedAt, turns, preview } of all.slice(0, SHOWN)) {
      const when = new Date(updatedAt).toISOString().slice(0, 16).replace("T", " ");
      console.log(`${id}  ${when} UTC  ${turns} turns  ${line(folder ?? "(no folder)")}\n    ${line(preview)}`);
    }
    if (all.length > SHOWN) console.log(`${all.length - SHOWN} older ones are not shown.`);
    return 0;
  } catch {
    console.error("The background service could not do that.");
    return 1;
  }
}
