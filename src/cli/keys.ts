// Splits raw terminal input into single keys and whole pastes, so that a paste with several lines
// cannot send several messages.

export const PASTE_START = "\x1b[200~";
export const PASTE_END = "\x1b[201~";

/** An escape sequence, CR LF, or one character. */
const KEYS = /\x1b(?:\[[0-?]*[ -/]*[@-~]|O[^]|[^])?|\r\n|[^]/gu;

export type KeyHandlers = {
  /** True while input is not wanted. A paste that starts then is ignored as a whole. */
  busy(): boolean;
  key(key: string): void;
  paste(text: string): void;
  ignored(): void;
};

/** How long a paste may send nothing before it is taken as ended. */
export const PASTE_WAIT_MS = 1000;

/** How many characters at the end of `data` may be the start of `marker`. */
function partial(data: string, marker: string, least: number): number {
  for (let size = marker.length - 1; size >= least; size--) {
    if (data.endsWith(marker.slice(0, size))) return size;
  }
  return 0;
}

export class KeyReader {
  private held = "";
  private pasting: { text: string; ignore: boolean } | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly handlers: KeyHandlers,
    private readonly pasteWait = PASTE_WAIT_MS,
  ) {}

  /** Stops the wait for the end of a paste. */
  close(): void {
    clearTimeout(this.timer);
  }

  read(chunk: string): void {
    this.split(chunk);
    // Ctrl-C alone does not restart the wait, so that pressing it again and again cannot hold it.
    if (this.pasting && chunk === "\x03") return;
    this.close();
    if (this.pasting) this.timer = setTimeout(() => this.endPaste(this.held), this.pasteWait);
  }

  private endPaste(rest = ""): void {
    const { text, ignore } = this.pasting!;
    this.pasting = undefined;
    this.held = "";
    if (ignore) this.handlers.ignored();
    else this.handlers.paste(text + rest);
  }

  private split(chunk: string): void {
    let data = this.held + chunk;
    this.held = "";
    while (data) {
      if (this.pasting) {
        const end = data.indexOf(PASTE_END);
        const stop = end === -1 ? data.length - partial(data, PASTE_END, 1) : end;
        this.pasting.text += data.slice(0, stop);
        if (end === -1) {
          this.held = data.slice(stop);
          return;
        }
        this.endPaste();
        data = data.slice(end + PASTE_END.length);
        continue;
      }
      const start = data.indexOf(PASTE_START);
      // A lone Escape key is not held back.
      const stop = start === -1 ? data.length - partial(data, PASTE_START, 2) : start;
      this.typed(data.slice(0, stop));
      if (start === -1) {
        this.held = data.slice(stop);
        return;
      }
      this.pasting = { text: "", ignore: this.handlers.busy() };
      data = data.slice(start + PASTE_START.length);
    }
  }

  private typed(data: string): void {
    // A terminal without bracketed paste sends several lines at once. Take that as a paste too.
    if (/[\r\n][^\r\n]/.test(data.replaceAll("\r\n", "\n")) && !/[\x03\x04\x1b]/.test(data)) {
      if (this.handlers.busy()) this.handlers.ignored();
      else this.handlers.paste(data);
      return;
    }
    for (const key of data.match(KEYS) ?? []) this.handlers.key(key);
  }
}
