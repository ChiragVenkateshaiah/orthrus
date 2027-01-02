// The chat on the screen, and the change to another one.
import { Chat, type Stored, type Writer } from "../cli/chat";
import type { Agent } from "../model/types";
import type { Library, Saved } from "./library";
import type { Transcript } from "./transcript";

export function chats(agent: Agent, out: Writer, err: Writer, shown: Transcript, library?: Library, first?: Stored) {
  let id = first?.session;
  const make = (stored?: Stored) => {
    id = stored?.session;
    return new Chat(agent, out, err, stored);
  };
  let current = make(first);

  /** Replaces the screen's text with the turns of another chat. */
  function show(stored?: Stored) {
    current = make(stored);
    shown.clear();
    for (const { user, answer } of stored?.turns ?? []) {
      shown.you(user);
      shown.answer(answer);
    }
  }

  return {
    get current() {
      return current;
    },
    /** Without a library nothing is saved, and a new chat only forgets the turns. */
    saves: library !== undefined,
    fresh: () => show(library?.fresh()),
    list: (): Promise<Saved[]> => library!.list(),
    /** False when the chat is gone. */
    async open(session: string) {
      const stored = await library!.open(session);
      if (stored) show(stored);
      return stored !== undefined;
    },
    async remove(session: string) {
      await library!.remove(session);
      // The chat on the screen is gone, so a new one starts.
      if (session === id) show(library!.fresh());
    },
  };
}

export type Chats = ReturnType<typeof chats>;
