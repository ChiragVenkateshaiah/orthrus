// What the background service and its clients agree on (ADR 0002).
import { createHmac } from "node:crypto";
import { z } from "zod";

export const HOST = "127.0.0.1";

/**
 * The largest request body. `mini` sends at most 100,000 characters, each at most 6 bytes in JSON,
 * in at most 100,000 turns of two messages with under 40 bytes of structure each. That is under
 * 8.6 million bytes.
 */
export const MAX_BODY = 10 * 1024 * 1024;

const PROOF_LABEL = "orthrus-service-proof";

/** Proves knowledge of the token for one nonce, on one port only. */
export function proof(token: string, nonce: string, port: number): string {
  return createHmac("sha256", token).update(`${PROOF_LABEL}\0${nonce}\0${port}`).digest("hex");
}

const hex32 = z.string().regex(/^[0-9a-f]{64}$/);

export const challengeRequest = z.strictObject({ nonce: hex32 });
export const challengeReply = z.object({ proof: hex32 });

export const streamRequest = z.strictObject({
  messages: z
    .array(z.strictObject({ role: z.enum(["system", "user", "assistant"]), content: z.string() }))
    .min(1),
  /** Where tools may read. The server checks it again. */
  folder: z.string().min(1).max(4096).optional(),
  save: z.strictObject({ session: z.uuid(), after: z.number().int().min(0) }).optional(),
});

const summary = z.object({
  id: z.uuid(),
  folder: z.string().nullable(),
  updatedAt: z.number(),
  turns: z.number(),
  preview: z.string(),
});
export const sessionList = z.object({ sessions: z.array(summary) });
export const sessionReply = z.object({
  id: z.uuid(),
  folder: z.string().nullable(),
  turns: z.array(z.object({ user: z.string(), answer: z.string() })),
});

/** One line of the reply to a stream request. */
export const agentEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({
    type: z.literal("tool"),
    name: z.string(),
    target: z.string(),
    ok: z.boolean(),
    note: z.string(),
  }),
  z.object({
    type: z.literal("done"),
    usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }).optional(),
  }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
    usage: z.object({ inputTokens: z.number(), outputTokens: z.number() }).optional(),
  }),
]);

/** The URL can only name this machine, so a changed file cannot send a client elsewhere. */
export const registration = z.object({
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/),
  pid: z.number().int().positive(),
  token: hex32,
  version: z.string().regex(/^[0-9A-Za-z.+-]{1,64}$/),
});
export type Registration = z.infer<typeof registration>;
