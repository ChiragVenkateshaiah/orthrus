// The `orthrus` command. It is started by bin/orthrus, which sets Bun up.
import { version } from "../../package.json";
import { run } from "../server/run";
import { parse } from "./args";
import { pickAgent } from "./client";
import { debugPaths } from "./debug";
import { startMini } from "./resume";
import { service } from "./service";
import { sessions } from "./sessions";
import { uninstall } from "./uninstall";

const HELP = `Usage:
  orthrus                   Open the chat screen; needs a terminal
  orthrus run "<message>"   Send one message and stream the answer
  orthrus mini              Chat in the terminal; /help lists the keys
  orthrus mini --continue   Go on with the latest saved chat of this folder; or give its ID
  orthrus sessions list     List the saved chats
  orthrus sessions delete <id>
                            Delete one
  orthrus service start     Start the background service; run and mini also start it
  orthrus service status    Say whether it runs
  orthrus service stop      Stop it
  orthrus service set disabled true
                            Do not use or start it automatically
  orthrus service unset disabled
                            Use it automatically again
  orthrus debug paths       Show where Orthrus and its files are; add a name for one path
  orthrus uninstall         Remove the service files and the command link; --dry-run shows what,
                            --force or -f does not ask
  orthrus --help, -h        Show this help
  orthrus --version, -v     Show the version

Put -- before a message that starts with a dash: orthrus run -- "-x"`;

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  // With no argument at a terminal, the UI opens. It is loaded only here.
  if (!args.length && process.stdin.isTTY && process.stdout.isTTY) {
    return (await import("../tui/start")).startTui();
  }
  const command = parse(args);
  switch (command.name) {
    case "help":
      console.log(HELP);
      return 0;
    case "version":
      console.log(version);
      return 0;
    case "run": {
      const picked = await pickAgent();
      return typeof picked === "number" ? picked : run(picked.agent, command.message);
    }
    case "mini":
      return startMini(command.resume);
    case "sessions":
      return sessions(command.action, command.action === "delete" ? command.id : undefined);
    case "service":
      return service[command.action]();
    case "paths":
      return debugPaths(command.which);
    case "uninstall":
      return uninstall(command);
    case "error":
      console.error(`${command.message}\n\n${HELP}`);
      return 2;
  }
}

process.exitCode = await main();
