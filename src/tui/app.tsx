// The chat screen: the transcript, one status line and the input.
import type { KeyBinding, SelectRenderable, TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/solid";
import { createSignal, For, Show } from "solid-js";
import type { Chats } from "./chats";
import type { Agent } from "../model/types";
import { clean } from "../text";
import type { Entry, Transcript } from "./transcript";

export const HELP = `/new         Start a new chat
/sessions    Open or delete a saved chat of this folder
/btw         Side question, not saved and without files: /btw <question>
/help        Show this help
/exit        Leave
Enter        Send the message
Alt+Enter    New line; Ctrl+J does the same
Esc          Stop the answer
Ctrl+C       Stop the answer; clear the typed text; leave when it is empty
Ctrl+D       Leave when the typed text is empty
Ctrl+P       Command menu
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

const COMMANDS = [
  { name: "/new", description: "Start a new chat", value: "/new" },
  { name: "/sessions", description: "Saved chats of this folder", value: "/sessions" },
  { name: "/help", description: "Keys and commands", value: "/help" },
  { name: "/exit", description: "Leave", value: "/exit" },
];

/** A list that takes the keys until it is closed. */
type Menu = {
  title: string;
  items: { name: string; description: string; value: string }[];
  choose(value: string): void;
  /** Asks first: `confirm` runs only for the item that `remove` named. */
  remove?(value: string): void;
  confirm?(value: string): void;
};

export type Props = {
  chats: Chats;
  /** Answers side questions; it has no tools. */
  side: Agent;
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
  const [menu, setMenu] = createSignal<Menu>();
  /** The chat that `y` deletes. */
  const [doomed, setDoomed] = createSignal<string>();
  let input!: TextareaRenderable;
  let scroll!: { scrollBy(delta: number, unit: "viewport"): void };
  let list: SelectRenderable | undefined;
  let answering: AbortController | undefined;
  /** Set while saved chats are read or changed; nothing else is done then. */
  let working = false;
  const stop = () => answering?.abort();
  props.stopper?.(stop);

  const close = () => {
    setDoomed(undefined);
    setMenu(undefined);
  };

  async function work(task: () => Promise<void>) {
    working = true;
    try {
      await task();
    } catch {
      close();
      props.transcript.note("The background service could not do that.");
    }
    working = false;
  }

  /** With `reload`, the list is shown again only if it is still open. */
  async function sessions(reload = false) {
    const saved = await props.chats.list();
    if (reload && !menu()) return;
    if (!saved.length) {
      close();
      return props.transcript.note("There is no saved chat for this folder.");
    }
    setDoomed(undefined);
    setMenu({
      title: "Saved chats. Enter opens, Delete removes, Esc closes.",
      items: saved.map(({ id, when, turns, preview }) => ({
        name: preview,
        description: `${when} UTC, ${turns} ${turns === 1 ? "turn" : "turns"}`,
        value: id,
      })),
      choose: (id) =>
        void work(async () => {
          close();
          if (!(await props.chats.open(id))) props.transcript.note("That chat is gone.");
        }),
      // A held Delete key repeats, so another key confirms.
      remove: (id) => void setDoomed(id),
      confirm: (id) =>
        void work(async () => {
          await props.chats.remove(id);
          // Esc may have closed the list meanwhile; it stays closed.
          if (!menu()) return;
          try {
            await sessions(true);
          } catch {
            close();
            props.transcript.note("The chat was deleted, but the list could not be read.");
          }
        }),
    });
  }

  function run(command: string) {
    if (command === "/exit") return props.leave();
    if (command === "/new") return props.chats.fresh();
    if (command === "/help") return props.transcript.note(HELP);
    if (command === "/sessions") {
      if (!props.chats.saves) return props.transcript.note("Chats are not saved, so there is no list.");
      return void work(sessions);
    }
    // An unknown command is not repeated, because it can hold a key.
    props.transcript.note("Unknown command. Type /help.");
  }

  async function submit() {
    const message = clean(input.plainText);
    // The text stays in the input while an answer runs.
    if (answering || working || !message.trim()) return;
    input.setText("");
    const btw = /^\/btw(?:\s+([\s\S]*))?$/.exec(message.trim());
    if (!btw && message.trim().startsWith("/")) return run(message.trim());
    const question = btw?.[1];
    if (btw && !question) return props.transcript.note("Type /btw <question>.");
    answering = new AbortController();
    setBusy(true);
    props.transcript.you(message);
    const chat = props.chats.current;
    if (question) {
      props.transcript.note("Side question: not saved, and not part of the chat.");
      await chat.ask(props.side, question, answering.signal);
    } else await chat.send(message, answering.signal);
    answering = undefined;
    setBusy(false);
  }

  /** The keys while a menu is open. None of them reaches the input. */
  function menuKey(open: Menu, name: string, ctrl: boolean) {
    if (name === "escape" || (ctrl && (name === "c" || name === "p"))) return close();
    if (working) return;
    const asked = doomed();
    setDoomed(undefined);
    if (asked && name === "y" && !ctrl) return open.confirm?.(asked);
    if (name === "up") list!.moveUp();
    else if (name === "down") list!.moveDown();
    const item = open.items[list!.getSelectedIndex()]!;
    if (name === "return" || name === "kpenter") open.choose(item.value);
    else if (name === "delete" || (ctrl && name === "d")) open.remove?.(item.value);
  }

  useKeyboard((key) => {
    const empty = !input.plainText;
    const open = menu();
    if (open) menuKey(open, key.name, key.ctrl);
    else if (key.ctrl && key.name === "c") {
      if (answering) stop();
      else if (!empty) input.setText("");
      else props.leave();
    } else if (key.ctrl && key.name === "d" && empty) props.leave();
    else if (key.ctrl && key.name === "p") {
      if (!answering && !working) {
        setMenu({
          title: "Commands. Enter runs, Esc closes.",
          items: COMMANDS,
          choose(command) {
            close();
            run(command);
          },
        });
      }
    } else if (key.name === "escape") stop();
    else if (key.name === "pageup") scroll.scrollBy(-0.5, "viewport");
    else if (key.name === "pagedown") scroll.scrollBy(0.5, "viewport");
    else return;
    key.preventDefault();
  });

  const status = () => {
    if (doomed()) return "Press y to delete this chat.";
    const open = menu();
    if (open) return open.title;
    return busy() ? "Answering. Esc stops." : "Enter sends. /help lists the keys. Each message is a paid request.";
  };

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
      <Show when={menu()} keyed>
        {(open: Menu) => (
          <box flexShrink={0} border borderColor={COLOR.you}>
            <select
              ref={(element: SelectRenderable) => (list = element)}
              height={Math.min(open.items.length * 2, 12)}
              options={open.items}
            />
          </box>
        )}
      </Show>
      <text flexShrink={0} fg={COLOR.note}>
        {status()}
      </text>
      <box flexShrink={0} border borderColor={COLOR.note}>
        <textarea
          ref={(element: TextareaRenderable) => (input = element)}
          focused
          minHeight={1}
          maxHeight={8}
          keyBindings={KEYS}
          // A paste does not reach the input while a list is open.
          onPaste={(event) => menu() && event.preventDefault()}
          onSubmit={submit}
        />
      </box>
    </box>
  );
}
