// The automatic start of the service (ADR 0002): `run` and `mini` use a service with this code, and
// start or replace one if needed.
import { codeVersion } from "../server/code";
import { EXIT } from "../server/exit";
import type { Registration } from "../server/protocol";
import { isDisabled } from "../server/settings";
import { ensureDir, stateDir, tryLock } from "../server/state";
import { findService } from "./client";
import { startService, stopService } from "./service";

const WAIT_MS = 10_000;

export type Ensured =
  | { kind: "service"; service: Registration }
  | { kind: "direct" }
  | { kind: "interrupted"; code: number };

const direct = (warning?: string): Ensured => {
  if (warning) console.error(`Warning: ${warning} Calling the model directly.`);
  return { kind: "direct" };
};

const UNSAFE = "the background service's folder or file is not safe to use.";

function free(dir: string): boolean {
  const lock = tryLock(dir);
  lock?.close();
  return lock !== undefined;
}

export async function ensureService(): Promise<Ensured> {
  const dir = stateDir();
  if (!dir) return direct();
  if (!ensureDir(dir)) return direct(UNSAFE);
  if (isDisabled(dir)) return direct();
  const current = codeVersion();
  const deadline = Date.now() + WAIT_MS;
  let started: number | undefined;
  while (Date.now() < deadline) {
    const found = await findService();
    if (found.kind === "unsafe") return direct(UNSAFE);
    if (found.kind === "running") {
      const { service } = found;
      if (service.version === current || service.pid === started) return { kind: "service", service };
      console.error("Replacing the background service, which runs other code.");
      if (!(await stopService(service))) await Bun.sleep(100);
    }
    // A held lock means that a service is starting, stopping or hung.
    if (!free(dir)) {
      await Bun.sleep(100);
      continue;
    }
    const result = await startService(dir);
    if (result.ok) {
      started = result.pid;
      console.error(`Started the background service (process ${result.pid}).`);
      // Used at once, so that a slow start is not then reported as a failure.
      const own = await findService();
      if (own.kind === "running" && own.service.pid === started) return { kind: "service", service: own.service };
    } else if (result.signal) {
      console.error("Interrupted.");
      return { kind: "interrupted", code: result.signal === "SIGINT" ? 130 : 143 };
    } else if (result.code === EXIT.noKey || result.code === EXIT.envFile) {
      return direct(); // The direct call gives the reason.
    } else if (result.code !== EXIT.busy && result.code !== 0) {
      // 0: another command stopped it before it was seen here.
      return direct("the background service did not start.");
    }
  }
  return direct("the background service could not be started or replaced.");
}
