# Getting started

Orthrus sends what you type to OpenAI, and each request costs money. Do not use it on files you
may not send there.

## Install

Install [Bun](https://bun.sh) 1.5.0 (see [`.bun-version`](../../.bun-version)). Then run this in
the Orthrus folder:

```sh
bun install --frozen-lockfile
bun link
```

`bun link` installs the `orthrus` command, which you can then start from any folder. Bun's global
bin folder (`~/.bun/bin` by default) must be on your `PATH`. The command is a shell script,
tested on Linux only.

## The API key

No API key is needed for the tests. To run against OpenAI, set `OPENAI_API_KEY` in your shell or,
on a development machine, in a `.env` file in the Orthrus folder, which Git ignores. Never commit
the key. Set a spending limit on the key in your OpenAI account.

`orthrus` reads only the `.env` file of the Orthrus folder, takes only `OPENAI_API_KEY` from it,
and a value already set in your shell wins over it. It reads the file only when it calls the model
itself or starts the service, which `run` and `mini` do on their own. A `.env`, `bunfig.toml` or `tsconfig.json` in the folder you start it
in has no effect on it.

## First run

```sh
orthrus run "Say hello"
```

This is a paid request. In a terminal, `orthrus` alone opens the [full-screen chat](tui.md). See also
[run](run.md), [mini](mini.md) and the [background service](service.md).

## Working on Orthrus

| Command | What it does |
|---|---|
| `bun run orthrus run "..."` | Run `orthrus` from this folder without `bun link` |
| `bun run typecheck` | Check types |
| `bun test` | Run the tests |
| `bun run verify` | Typecheck, then test; CI runs this |
