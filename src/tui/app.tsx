// The chat screen: the transcript, one status line and the input.
import type { KeyBinding, TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/solid";
import { createSignal, For } from "solid-js";
import type { Chat } from "../cli/chat";
import { clean } from "../text";
import type { Entry, Transcript } from "./transcript";

export const HELP = `/help        Show this help
/exit        Leave
Enter        Send the message
Alt+Enter    New line; Ctrl+J does the same
Esc          Stop the answer
Ctrl+C       Stop the answer; clear the typed text; leave when it is empty
Ctrl+D       Leave when the typed text is empty
PageUp/Down  Scroll`;

const KEYS: KeyBinding[] = [
  { name: "return", action: "submit" },
  { name: "kpenter", action: "submit" },
  { name: "return", meta: true, action: "newline" },
  { name: "return", shift: true, action: "newline" },
  { name: "linefeed", action: "newline" },
  // Ctrl+J, as a terminal with the Kitty keyboard protocol sends it.
  { name: "j", ctrl: true, action: "newline" },
];

const COLOR: Record<Entry["kind"], string | undefined> = { you: "#7aa2f7", answer: undefined, note: "#888888" };

export type Props = {
  chat: Chat;
  transcript: Transcript;
  /** What the model can read, and whether the chat is saved. */
  header: string;
  /** Ends a running answer too. */
  leave: () => void;
  /** Gets the function that stops a running answer, for a signal. */
  stopper?: (stop: () => void) => void;
};

export function App(props: Props) {
  const [busy, setBusy] = createSignal(false);
  let input!: TextareaRenderable;
  let scroll!: { scrollBy(delta: number, unit: "viewport"): void };
  let answering: AbortController | undefined;
  const stop = () => answering?.abort();
  props.stopper?.(stop);

  async function submit() {
    const message = clean(input.plainText);
    // The text stays in the input while an answer runs.
    if (answering || !message.trim()) return;
    input.setText("");
    const word = message.trim();
    if (word.startsWith("/")) {
      if (word === "/exit") return props.leave();
      // An unknown command is not repeated, because it can hold a key.
      return props.transcript.note(word === "/help" ? HELP : "Unknown command. Type /help.");
    }
    answering = new AbortController();
    setBusy(true);
    props.transcript.you(message);
    await props.chat.send(message, answering.signal);
    answering = undefined;
    setBusy(false);
  }

  useKeyboard((key) => {
    const empty = !input.plainText;
    if (key.ctrl && key.name === "c") {
      if (answering) stop();
      else if (!empty) input.setText("");
      else props.leave();
    } else if (key.ctrl && key.name === "d" && empty) props.leave();
    else if (key.name === "escape") stop();
    else if (key.name === "pageup") scroll.scrollBy(-0.5, "viewport");
    else if (key.name === "pagedown") scroll.scrollBy(0.5, "viewport");
    else return;
    key.preventDefault();
  });

  return (
    <box flexDirection="column" width="100%" height="100%">
      <text flexShrink={0} fg={COLOR.note}>
        {props.header}
      </text>
      <scrollbox ref={(element) => (scroll = element)} flexGrow={1} stickyScroll stickyStart="bottom">
        <For each={props.transcript.entries()}>
          {(entry) => (
            <text flexShrink={0} marginTop={entry.kind === "note" ? 0 : 1} fg={COLOR[entry.kind]}>
              {entry.kind === "you" ? `> ${entry.text()}` : entry.text().replace(/\n+$/, "")}
            </text>
          )}
        </For>
      </scrollbox>
      <text flexShrink={0} fg={COLOR.note}>
        {busy() ? "Answering. Esc stops." : "Enter sends. /help lists the keys. Each message is a paid request."}
      </text>
      <box flexShrink={0} border borderColor={COLOR.note}>
        <textarea
          ref={(element: TextareaRenderable) => (input = element)}
          focused
          minHeight={1}
          maxHeight={8}
          keyBindings={KEYS}
          onSubmit={submit}
        />
      </box>
    </box>
  );
}
