// Opens the terminal screen and runs the chat on it. Load this only after compile.ts.
import { CliRenderEvents, createCliRenderer, type CliRenderer } from "@opentui/core";
import { render } from "@opentui/solid";
import type { Stored } from "../cli/chat";
import type { Agent } from "../model/types";
import { App } from "./app";
import { chats } from "./chats";
import type { Library } from "./library";
import { transcript } from "./transcript";

const ERRORS = ["uncaughtException", "unhandledRejection"] as const;

/** Runs until the user leaves, and returns the exit code. */
export async function screen(agent: Agent, side: Agent, header: string, library?: Library, stored?: Stored): Promise<number> {
  const shown = transcript();
  // The chat writes to the screen, and after the screen is closed to the terminal.
  let state: "open" | "closing" | "closed" = "open";
  const chat = chats(
    agent,
    { write: (text) => state === "open" && shown.answer(text) },
    {
      write(text) {
        if (state === "open") shown.note(text);
        else if (state === "closed") process.stderr.write(text);
      },
    },
    shown,
    library,
    stored,
  );

  let stop = () => {};
  let code: number | undefined;
  let failed = false;
  let renderer: CliRenderer | undefined;
  const closed = Promise.withResolvers<void>();
  const leave = (exit: number) => {
    code ??= exit;
    state = "closing";
    stop();
    renderer?.destroy(); // Gives the terminal back.
  };
  // The error itself is not printed, because it can quote the key.
  const fail = () => {
    failed = true;
    leave(1);
  };
  // Set before the screen opens, so that an early signal cannot leave the terminal in raw mode.
  const signals = { SIGINT: () => leave(130), SIGTERM: () => leave(143), SIGHUP: () => leave(129) };
  for (const [name, handler] of Object.entries(signals)) process.on(name, handler);
  const theirs = ERRORS.map((name) => process.listeners(name));
  try {
    renderer = await createCliRenderer({
      exitOnCtrlC: false,
      exitSignals: [],
      // Both keep the console overlay shut, which can save a log file into the current folder.
      consoleMode: "disabled",
      openConsoleOnError: false,
      // A click would take the focus, and with it the typing, away from the input.
      autoFocus: false,
    });
    renderer.once(CliRenderEvents.DESTROY, () => closed.resolve());
    // The library prints a raw error and goes on. Its handlers are replaced with ours.
    (renderer as unknown as { handleError: () => void }).handleError = fail;
    for (const [i, name] of ERRORS.entries()) {
      for (const listener of process.listeners(name)) {
        if (!theirs[i]!.includes(listener)) process.off(name, listener as never);
      }
      process.on(name, fail);
    }
    if (code === undefined) {
      await render(
        () => (
          <App
            chats={chat}
            side={side}
            transcript={shown}
            header={header}
            leave={() => leave(0)}
            stopper={(value) => (stop = value)}
          />
        ),
        renderer,
      );
      await closed.promise;
    }
  } catch {
    fail();
  } finally {
    for (const [name, handler] of Object.entries(signals)) process.off(name, handler);
    for (const name of ERRORS) process.off(name, fail);
    renderer?.destroy();
    // Whatever is written before this is lost with the screen.
    await renderer?.closed.catch(() => {});
    state = "closed";
    if (failed) process.stderr.write("The chat screen failed and was closed.\n");
    await chat.current.leave();
  }
  return code ?? 0;
}
