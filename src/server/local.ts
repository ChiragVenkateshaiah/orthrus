// Requests to the service on this machine, and the proof that it is the service.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { challengeReply, proof, type Registration } from "./protocol";

/** How long the service has to answer a challenge. */
const PROOF_WAIT_MS = 2000;

/**
 * A fetch that never uses a proxy, never prints the request and follows no redirect. Bun reads the
 * proxy variables when the request is made and has no option to ignore them, so they are hidden
 * for the call. `timeout: false` keeps a quiet stream open.
 */
export function localFetch(url: string, init: RequestInit): Promise<Response> {
  const hidden = Object.entries(process.env).filter(([name]) => /^(https?|all)_proxy$/i.test(name));
  for (const [name] of hidden) delete process.env[name];
  try {
    return fetch(url, { ...init, redirect: "error", verbose: false, timeout: false } as RequestInit);
  } finally {
    for (const [name, value] of hidden) process.env[name] = value;
  }
}

/**
 * True when the server at the registered URL knows the token. Neither the token nor anything of
 * the user is sent.
 */
export async function prove(service: Registration, signal?: AbortSignal): Promise<boolean> {
  const nonce = randomBytes(32).toString("hex");
  const limit = AbortSignal.timeout(PROOF_WAIT_MS);
  try {
    const response = await localFetch(`${service.url}/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nonce }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    if (!response.ok) return false;
    const reply = challengeReply.parse(await response.json());
    const expected = proof(service.token, nonce, Number(new URL(service.url).port));
    return timingSafeEqual(Buffer.from(reply.proof), Buffer.from(expected));
  } catch {
    return false;
  }
}
