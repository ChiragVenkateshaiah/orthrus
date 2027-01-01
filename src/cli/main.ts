// The `orthrus` command. It is started by bin/orthrus, which sets Bun up.
import { version } from "../../package.json";
import { run } from "../server/run";
import { parse } from "./args";

const HELP = `Usage:
  orthrus run "<message>"   Send one message and stream the answer
  orthrus --help, -h        Show this help
  orthrus --version, -v     Show the version

Put -- before a message that starts with a dash: orthrus run -- "-x"`;

async function main(): Promise<number> {
  const command = parse(process.argv.slice(2));
  switch (command.name) {
    case "help":
      console.log(HELP);
      return 0;
    case "version":
      console.log(version);
      return 0;
    case "run":
      return run(command.message);
    case "error":
      console.error(`${command.message}\n\n${HELP}`);
      return 2;
  }
}

process.exitCode = await main();
