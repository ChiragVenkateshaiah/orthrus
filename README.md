# Orthrus

A coding agent console with a command line client and, later, a web app, built from scratch.

## Status

Early. One command sends one message to the model: there is no agent yet.

The tech stack and build order are in
[ADR 0001](docs/adr/0001-tech-stack-and-build-order.md).

## Data sent to OpenAI

Orthrus reaches its model through the OpenAI API. Once the agent works, every prompt, and every
file it reads into a prompt, goes to OpenAI. Do not use it on files you may not send there.

## Setup

Install [Bun](https://bun.sh) 1.5.0 (see `.bun-version`), then:

```sh
bun install --frozen-lockfile
```

No API key is needed for the tests. To run against OpenAI, set `OPENAI_API_KEY` in your shell or,
on a development machine, in a local `.env` file, which Git ignores. Never commit the key.

## Ask one question

```sh
bun run ask "Say hello"
```

The answer streams to the terminal; Ctrl-C stops it. The call costs money on your OpenAI account.
Bun does not load `.env` on its own here (`bunfig.toml`); only `ask` loads it. A value already set
in your shell wins over the file.

## Commands

| Command | What it does |
|---|---|
| `bun run ask "..."` | Send one message and stream the answer |
| `bun run typecheck` | Check types |
| `bun test` | Run the tests |
| `bun run verify` | Typecheck, then test; CI runs this |

## License

[MIT](LICENSE)
