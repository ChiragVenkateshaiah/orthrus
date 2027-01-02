// What the chat screen shows, in the order it arrived.
import { createSignal, type Accessor, type Setter } from "solid-js";
import { clean } from "../text";

export type Kind = "you" | "answer" | "note";
export type Entry = { kind: Kind; text: Accessor<string>; setText: Setter<string> };

export function transcript() {
  const [entries, setEntries] = createSignal<Entry[]>([]);
  const add = (kind: Kind, value: string) => {
    const [text, setText] = createSignal(value);
    setEntries((all) => [...all, { kind, text, setText }]);
  };
  return {
    entries,
    clear: () => void setEntries([]),
    you: (value: string) => add("you", clean(value)),
    /** A piece of the answer. It joins the answer that the screen ends with. */
    answer(piece: string) {
      const last = entries().at(-1);
      if (last?.kind === "answer") last.setText((text) => text + clean(piece));
      else if (clean(piece).trim()) add("answer", clean(piece));
    },
    note(value: string) {
      const line = clean(value).replace(/^\n+|\n+$/g, "");
      if (line) add("note", line);
    },
  };
}

export type Transcript = ReturnType<typeof transcript>;
