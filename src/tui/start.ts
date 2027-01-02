// Starts the terminal UI. The screen is loaded after compile.ts, which it needs.
import type { Ui } from "../cli/resume";
import { startMini } from "../cli/resume";
import { clean } from "../text";
import "./compile";

const ui: Ui = async ({ agent, folder }, stored) => {
  const { screen } = await import("./screen");
  const where = folder ? `Orthrus can read ${clean(folder).replaceAll("\n", "")}` : "File reading is off here";
  return screen(agent, `${where}. ${stored ? "Saved chat." : "This chat is not saved."}`, stored);
};

export const startTui = () => startMini(undefined, ui);
