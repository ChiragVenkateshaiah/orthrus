# Orthrus

A coding agent console with a command line client and, later, a web app, built from scratch.

## Status

Early. `orthrus run` sends one message to the model, `orthrus mini` is a small chat and `orthrus`
alone opens a full-screen chat. All of them go through a background service that starts on its own.
The agent can list, search and read files in the folder where you start it.

## Data sent to OpenAI

Orthrus reaches its model through the OpenAI API, so every prompt goes to OpenAI. Once the agent
reads a file, its content goes there too. Do not use it on files you may not send there.

## Quick start

Install [Bun](https://bun.sh) 1.5.0, then in the Orthrus folder:

```sh
bun install --frozen-lockfile
bun link
orthrus run "Say hello"
```

Set `OPENAI_API_KEY` first, and never commit it. Each request costs money on your OpenAI account,
so set a spending limit on the key. Details are in
[getting started](docs/guide/getting-started.md).

## Commands

| Command | What it does |
|---|---|
| [`orthrus run "..."`](docs/guide/run.md) | Send one message and stream the answer (paid) |
| [`orthrus`](docs/guide/tui.md) | Full-screen chat; early (each message is paid) |
| [`orthrus mini`](docs/guide/mini.md) | Chat in the terminal (each message is paid; with piped input, each line) |
| [`orthrus mini --continue`](docs/guide/sessions.md) | Go on with a saved chat |
| [`orthrus sessions list`](docs/guide/sessions.md) | List saved chats; `delete <id>` removes one |
| [`orthrus service start`](docs/guide/service.md) | Start the background service, which holds the key until stopped |
| [`orthrus service status`](docs/guide/service.md) | Say whether it runs |
| [`orthrus service stop`](docs/guide/service.md) | Stop it |
| [`orthrus service set disabled true`](docs/guide/service.md#automatic-start) | Turn automatic start off; `unset disabled` turns it on |
| [`orthrus debug paths`](docs/guide/paths.md) | Show where Orthrus and its files are |
| [`orthrus uninstall`](docs/guide/uninstall.md) | Remove the service files and the command link |
| `orthrus --help`, `-h` | Show help |
| `orthrus --version`, `-v` | Show the version |

## Documentation

[All documents](docs/README.md), including the [guide](docs/guide/getting-started.md). The guide is
also on the [documentation site](https://chiragvenkateshaiah.github.io/orthrus/docs/).

## License

[MIT](LICENSE)
