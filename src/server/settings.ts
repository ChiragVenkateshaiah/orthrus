// The one setting: whether `run` and `mini` use the service on their own (ADR 0002). It is a marker
// file in the service folder.
import { lstatSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DISABLED_FILE = "service.disabled";

export function isDisabled(dir: string): boolean {
  return lstatSync(join(dir, DISABLED_FILE), { throwIfNoEntry: false }) !== undefined;
}

export function setDisabled(dir: string, disabled: boolean): void {
  const file = join(dir, DISABLED_FILE);
  if (disabled) writeFileSync(file, "", { mode: 0o600 });
  else rmSync(file, { force: true });
}
