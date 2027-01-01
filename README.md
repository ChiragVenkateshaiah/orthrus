# Orthrus

A coding agent console with a command line client and, later, a web app, built from scratch.

## Status

Early. `orthrus run` sends one message to the model, `orthrus mini` is a small chat and both can go
through a background service that you start by hand. There are no tools yet, so there is no agent.

The tech stack is in [ADR 0001](docs/adr/0001-tech-stack-and-build-order.md), the build order in
[the roadmap](docs/roadmap.md) and the rules for decision records in
[docs/adr/README.md](docs/adr/README.md).

## Data sent to OpenAI

Orthrus reaches its model through the OpenAI API. Once the agent works, every prompt, and every
file it reads into a prompt, goes to OpenAI. Do not use it on files you may not send there.

## Setup

Install [Bun](https://bun.sh) 1.5.0 (see `.bun-version`), then:

```sh
bun install --frozen-lockfile
bun link
```

`bun link` installs the `orthrus` command, which you can then start from any folder. Bun's global
bin folder (`~/.bun/bin` by default) must be on your `PATH`. The command is a shell script,
tested on Linux only.

No API key is needed for the tests. To run against OpenAI, set `OPENAI_API_KEY` in your shell or,
on a development machine, in a `.env` file in the Orthrus folder, which Git ignores. Never commit
the key.

## Usage

```sh
orthrus run "Say hello"
orthrus mini
orthrus service start
orthrus service status
orthrus service stop
orthrus --help
orthrus --version
```

`run` sends the remaining words as one message. The answer streams to the terminal; Ctrl-C stops
it. The call costs money on your OpenAI account. Put `--` before a message that starts with a
dash: `orthrus run -- "-x"`.

`orthrus` reads only the `.env` file of the Orthrus folder, takes only `OPENAI_API_KEY` from it,
and a value already set in your shell wins over it. It reads the file only when it calls the model
itself or starts the service. A `.env`, `bunfig.toml` or `tsconfig.json` in the folder you start it
in has no effect on it.

### `orthrus mini`

A line-based chat in the terminal. Each message is sent with the earlier turns, so the model can
refer to them, and each one costs money. The token use of each turn goes to stderr. The history is
kept in memory only and is gone when you leave. A turn that fails, is refused or is stopped is not
kept. One request carries at most 100,000 characters of conversation: after that the oldest turns
are no longer sent, and `mini` says so once. A longer single message is not sent.

| Input | Effect |
|---|---|
| `/help` | List these |
| `/exit` | Leave |
| Ctrl-C | Stop the answer; clear the typed text; leave when the prompt is empty |
| Ctrl-D | Leave when the prompt is empty |
| Ctrl-L | Clear the screen |

Other input that starts with `/` is not sent. A pasted block of several lines is one message: its
line breaks show as `␤`. In a terminal with bracketed paste, nothing is sent until you press
Enter. Anything you type or paste while an answer streams is ignored.

With piped input, such as `printf 'one\ntwo\n' | orthrus mini`, **each line is a separate message
and a separate paid request**. The chat ends at the end of the input, or with exit code 1 at the
first failed answer. To send a whole file as one message, use `orthrus run`.

### Background service

`orthrus service start` starts a server in the background that holds the key and calls the model.
It is not started automatically, and it does not start at login. While it runs, `run` and `mini`
send their messages through it and say so on stderr; otherwise they call the model directly. The
decision is [ADR 0002](docs/adr/0002-background-service.md), and the limits of its protection are in
[the threat model](docs/threat-model.md).

- **A running service keeps the code and the key it started with.** After you update Orthrus or
  change the key, run `orthrus service stop` and then `orthrus service start`.
- It listens on `127.0.0.1` only, on a random port, with a new token at each start. The address,
  process ID, token and version are in `service.json` in `$XDG_STATE_HOME/orthrus/` or
  `~/.local/state/orthrus/`. The folder must be yours with mode `0700` and the file `0600`.
- Before `orthrus` sends the token or your message, the service must prove that it knows the token.
  If it cannot, `run` and `mini` warn and call the model directly. After a crash the warning stays
  until the next `orthrus service start`.
- If the service stops while `mini` is open, the next message fails and is not sent. Run
  `orthrus service start`, and the open `mini` can continue, or start `mini` again to call the model
  directly.
- `stop` ends open answers. A service that hangs must be ended by hand.
- It writes no log, so it prints no reason when it ends after it has started.

## Commands

| Command | What it does |
|---|---|
| `bun run orthrus run "..."` | Run `orthrus` from this folder without `bun link` |
| `bun run typecheck` | Check types |
| `bun test` | Run the tests |
| `bun run verify` | Typecheck, then test; CI runs this |

## License

[MIT](LICENSE)
