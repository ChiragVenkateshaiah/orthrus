// `orthrus service start|status|stop`.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { EXIT } from "../server/exit";
import { localFetch, prove } from "../server/local";
import { NO_KEY, UNREADABLE_ENV } from "../server/model";
import { checkDir, ensureDir, readRegistration, stateDir, tryLock } from "../server/state";
import { findService } from "./client";

const ROOT = join(import.meta.dir, "..", "..");
const START_WAIT_MS = 10_000;
const STOP_WAIT_MS = 5000;

const UNSAFE =
  "The service folder or file is not safe to use. The folder must be yours, with mode 0700, and the file 0600.";
const HUNG = "A service that hangs must be ended by hand.";

const REASONS: Record<number, string> = {
  [EXIT.noKey]: NO_KEY,
  [EXIT.setup]: "Could not set up the OpenAI client.",
  [EXIT.busy]: `Another service is starting, running or hung. ${HUNG}`,
  [EXIT.unsafe]: UNSAFE,
  [EXIT.envFile]: UNREADABLE_ENV,
};

/** Starts the service process with the same Bun protections as bin/orthrus. */
function launch() {
  const env = { ...process.env };
  delete env.BUN_OPTIONS;
  delete env.BUN_INSPECT;
  delete env.BUN_INSPECT_PRELOAD;
  const args = [
    `--config=${join(ROOT, "bunfig.toml")}`,
    `--tsconfig-override=${join(ROOT, "tsconfig.json")}`,
    "--no-install",
    join(ROOT, "src", "server", "service-main.ts"),
  ];
  // Its own session, so that Ctrl-C or a closed terminal does not reach it. No output at all.
  return spawn(process.execPath, args, { cwd: "/", env, detached: true, stdio: "ignore" });
}

async function start(): Promise<number> {
  const dir = stateDir();
  if (!dir || !ensureDir(dir)) {
    console.error(UNSAFE);
    return 1;
  }
  const found = await findService();
  if (found.kind === "running") {
    console.error(`The service already runs (process ${found.service.pid}).`);
    return 1;
  }

  // From before the child exists, so that an interrupted start does not leave it running.
  let interrupted: NodeJS.Signals | undefined;
  const interrupt = (signal: NodeJS.Signals) => (interrupted = signal);
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    return await launchAndWait(dir, () => interrupted);
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

async function launchAndWait(dir: string, interrupted: () => NodeJS.Signals | undefined): Promise<number> {
  const child = launch();
  let ended: number | undefined;
  child.on("exit", (code) => (ended = code ?? 1));
  child.on("error", () => (ended = 1));
  child.unref();
  const deadline = Date.now() + START_WAIT_MS;
  while (!interrupted() && ended === undefined && Date.now() < deadline) {
    const read = readRegistration(dir);
    if (read.kind === "found" && read.registration.pid === child.pid) {
      if ((await prove(read.registration)) && !interrupted()) {
        console.log(`Started the service at ${read.registration.url} (process ${child.pid}).`);
        return 0;
      }
    }
    await Bun.sleep(25);
  }
  if (ended === undefined) child.kill("SIGKILL"); // Our own child, which has not been reported.
  const signal = interrupted();
  if (signal) {
    console.error("Interrupted. The service was not started.");
    return signal === "SIGINT" ? 130 : 143;
  }
  console.error((ended !== undefined && REASONS[ended]) || "The service did not start.");
  return 1;
}

/** True when no process holds the service's lock. */
function free(dir: string): boolean {
  const lock = tryLock(dir);
  lock?.close();
  return lock !== undefined;
}

/** With no registration: reports a process that still holds the lock, if one does. */
function orphaned(): boolean {
  const dir = stateDir();
  // The lock is not tried on a missing folder.
  if (!dir || checkDir(dir) !== "ok" || free(dir)) return false;
  console.error(
    "A service holds the lock but has no registration. It must be ended by hand.",
  );
  return true;
}

/** For a service that did not prove itself: is it gone, or does a process still hold the lock? */
function unproven(pid: number): number {
  const dir = stateDir()!;
  if (free(dir)) {
    console.log("Not running. An old registration remains, which the next start replaces.");
    return 1;
  }
  console.error(`The service does not answer; nothing was sent to it. ${HUNG} Process ID: ${pid}`);
  return 1;
}

async function status(): Promise<number> {
  const found = await findService();
  switch (found.kind) {
    case "running": {
      const { url, pid, version } = found.service;
      console.log(`Running at ${url} (process ${pid}, version ${version}).`);
      return 0;
    }
    case "unproven":
      return unproven(found.service.pid);
    case "unsafe":
      console.error(UNSAFE);
      return 1;
    case "none":
      if (!orphaned()) console.log("Not running.");
      return 1;
  }
}

async function stop(): Promise<number> {
  const found = await findService(); // The challenge runs before the token is sent.
  if (found.kind === "unproven") return unproven(found.service.pid);
  if (found.kind === "unsafe") {
    console.error(UNSAFE);
    return 1;
  }
  if (found.kind === "none") {
    if (orphaned()) return 1;
    console.log("Not running.");
    return 0;
  }
  const { url, token, pid } = found.service;
  try {
    const response = await localFetch(`${url}/stop`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(STOP_WAIT_MS),
    });
    await response.arrayBuffer();
    const deadline = Date.now() + STOP_WAIT_MS;
    while (response.ok && Date.now() < deadline) {
      // The lock is free once the process has ended or closed it.
      if (free(stateDir()!)) {
        console.log("Stopped.");
        return 0;
      }
      await Bun.sleep(25);
    }
  } catch {
    // Reported below.
  }
  console.error(`The service did not stop. ${HUNG} Process ID: ${pid}`);
  return 1;
}

export const service = { start, status, stop };
