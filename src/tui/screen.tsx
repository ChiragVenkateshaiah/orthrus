// Opens the terminal screen and runs the chat on it. Load this only after compile.ts.
import { CliRenderEvents, createCliRenderer } from "@opentui/core";
import { render } from "@opentui/solid";
import { Chat, type Stored } from "../cli/chat";
import type { Agent } from "../model/types";
import { App } from "./app";
import { transcript } from "./transcript";

/** Runs until the user leaves, and returns the exit code. */
export async function screen(agent: Agent, header: string, stored?: Stored): Promise<number> {
  const shown = transcript();
  // After the screen is closed, what the chat still says goes to the terminal.
  let open = true;
  const chat = new Chat(
    agent,
    { write: (text) => open && shown.answer(text) },
    { write: (text) => (open ? shown.note(text) : process.stderr.write(text)) },
    stored,
  );
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    exitSignals: [],
    // The console overlay can save a log file into the current folder.
    consoleMode: "disabled",
  });
  const closed = Promise.withResolvers<void>();
  renderer.once(CliRenderEvents.DESTROY, () => closed.resolve());
  let stop = () => {};
  let code = 0;
  const leave = (exit: number) => {
    code = exit;
    stop();
    renderer.destroy(); // Gives the terminal back.
  };
  const signals = { SIGINT: () => leave(130), SIGTERM: () => leave(143), SIGHUP: () => leave(129) };
  for (const [name, handler] of Object.entries(signals)) process.on(name, handler);
  try {
    await render(
      () => (
        <App
          chat={chat}
          transcript={shown}
          header={header}
          leave={() => leave(0)}
          stopper={(value) => (stop = value)}
        />
      ),
      renderer,
    );
    await closed.promise;
    return code;
  } finally {
    open = false;
    for (const [name, handler] of Object.entries(signals)) process.off(name, handler);
    renderer.destroy();
    await chat.leave();
  }
}
