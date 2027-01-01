# Orthrus

A coding agent console with a command line client and, later, a web app, built from scratch.

## Status

Early. `orthrus run` sends one message to the model: there is no agent yet.

The tech stack and build order are in
[ADR 0001](docs/adr/0001-tech-stack-and-build-order.md).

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
orthrus --help
orthrus --version
```

`run` sends the remaining words as one message. The answer streams to the terminal; Ctrl-C stops
it. The call costs money on your OpenAI account. Put `--` before a message that starts with a
dash: `orthrus run -- "-x"`.

`orthrus` loads only the `.env` file of the Orthrus folder, and a value already set in your shell
wins over it. A `.env`, `bunfig.toml` or `tsconfig.json` in the folder you start it in has no
effect on it.

## Commands

| Command | What it does |
|---|---|
| `bun run orthrus run "..."` | Run `orthrus` from this folder without `bun link` |
| `bun run typecheck` | Check types |
| `bun test` | Run the tests |
| `bun run verify` | Typecheck, then test; CI runs this |

## License

[MIT](LICENSE)
