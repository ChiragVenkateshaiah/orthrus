# Orthrus

A coding agent console with a command line client and, later, a web app, built from scratch.

## Status

Early. Only the repository base exists: there is no agent yet.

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

No API key is needed for the tests. To run against OpenAI later, set `OPENAI_API_KEY` in your
shell or, on a development machine, in a local `.env` file, which Git ignores. Never commit the key.

## Commands

| Command | What it does |
|---|---|
| `bun run typecheck` | Check types |
| `bun test` | Run the tests |
| `bun run verify` | Typecheck, then test; CI runs this |

## License

[MIT](LICENSE)
