// `orthrus debug paths [name]`. Only paths are printed; no file is read.
import { stateDir } from "../server/state";
import { dbPath } from "../server/store";
import { ENV_FILE, homeDir, ROOT } from "../paths";
import { clean } from "../text";

export const PATH_NAMES = ["home", "root", "env", "state", "db"] as const;
export type PathName = (typeof PATH_NAMES)[number];

const PATHS: Record<PathName, () => string | undefined> = {
  home: homeDir,
  root: () => ROOT,
  env: () => ENV_FILE,
  state: stateDir,
  db: () => {
    const dir = stateDir();
    return dir && dbPath(dir);
  },
};

/** One path alone, for use in a script, or all of them with their names. */
export function debugPaths(which?: PathName): number {
  const shown = (name: PathName) => clean(PATHS[name]() ?? "");
  if (which) {
    const path = shown(which);
    if (!path) {
      console.error("There is no absolute path for that: check HOME and XDG_STATE_HOME.");
      return 1;
    }
    console.log(path);
    return 0;
  }
  for (const name of PATH_NAMES) console.log(`${name.padEnd(6)} ${shown(name) || "(none)"}`);
  return 0;
}
