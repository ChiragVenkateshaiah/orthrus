/** C0 and C1 controls and DEL, except tab and newline. */
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** Removes single characters, so a sequence split across chunks is covered too. */
export const clean = (text: string) => text.replace(CONTROLS, "");
