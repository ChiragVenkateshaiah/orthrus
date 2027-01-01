// The background service process. `orthrus service start` runs it detached with no output; the
// exit code says why it did not start.
import { serve } from "./app";
import { codeVersion } from "./code";
import { prove } from "./local";
import { createModel, NO_KEY, UNREADABLE_ENV } from "./model";
import { EXIT } from "./exit";
import { openStore } from "./store";
import { ensureDir, readRegistration, removeRegistration, stateDir, tryLock, writeRegistration } from "./state";

// Read at once, so that it is the code that was loaded.
const version = codeVersion();
const dir = stateDir();
if (!dir || !ensureDir(dir)) process.exit(EXIT.unsafe);
const lock = tryLock(dir);
if (!lock) process.exit(EXIT.busy);
const old = readRegistration(dir);
if (old.kind === "found" && (await prove(old.registration))) process.exit(EXIT.busy);

let problem = "";
const model = createModel((message) => (problem = message));
if (!model) {
  const codes: Record<string, number> = { [NO_KEY]: EXIT.noKey, [UNREADABLE_ENV]: EXIT.envFile };
  process.exit(codes[problem] ?? EXIT.setup);
}

const store = openStore(dir);
if (!store) process.exit(EXIT.store);

let ending = false;
async function end() {
  if (ending) return;
  ending = true;
  removeRegistration(dir!, service.token);
  await service.stop();
  store!.close();
  lock!.close();
  process.exit(0);
}

const service = serve(model, end, store);
process.on("SIGINT", end);
process.on("SIGTERM", end);
writeRegistration(dir, { url: service.url, pid: process.pid, token: service.token, version });
