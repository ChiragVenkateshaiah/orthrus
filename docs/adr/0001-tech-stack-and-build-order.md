# ADR 0001: Tech stack and build order

- Date: 2027-01-01
- Status: Accepted (owner, 2027-01-01)
- Amended: 2027-01-01 (owner): rule 1 permits a local `.env` file; model and API chosen; corrected in
  Consequences the fact of what loads `.env`: `bin/orthrus`; 2027-01-01 (owner): `run` and `mini`
  come before step 2; 2027-01-01 (owner): build order moved to the roadmap; 2027-01-01 (owner):
  [ADR 0002](0002-background-service.md): from step 3a `bin/orthrus` no longer loads `.env`, and
  direct model calls are an exception to rule 1; 2027-01-02 (owner): [ADR 0003](0003-file-access-for-tools.md) closes the
  open item on files that are never read

## Context

Orthrus is a coding agent console with a command line client and, later, a web app. It is built
from scratch by one engineer. No code from Cerberus is used.

- OpenCode is the reference for design and behaviour.
- Development is local. The model is reached through the OpenAI API, so the machine runs no model.
- Orthrus may later run as a separate application on the Cerberus AWS platform. That is a later
  decision.
- The repository is public.

## Decision

| Part | Choice | Reason |
|---|---|---|
| Language and runtime | TypeScript on Bun | One language for server, clients and tests; matches the reference |
| Terminal UI | OpenTUI with SolidJS | Used by the reference; already familiar to the author |
| HTTP server | Hono | Small, with streaming support |
| Validation | Zod | One schema for API input and tool arguments |
| Model access | Official OpenAI SDK behind our own interface | Model and tool calls stay visible and testable |
| Storage | SQLite through `bun:sqlite` | No database server and no extra package |
| Web app | SolidJS with Vite, after the command line works | Shares types and logic with the terminal client |
| Tests | `bun test` with a fake model | Free and repeatable |

The agent loop is our own code. Pin exact versions and commit `bun.lock`.

## Not chosen

| Option | Why not now |
|---|---|
| Python server | It adds a second language and a second toolchain. Python can be used later for evals. |
| Vercel AI SDK | It helps with many providers. Orthrus starts with one. |
| Agent frameworks | The agent loop is the core of the product and must be understood. |
| ORM | Plain SQL is enough for sessions and messages. |
| Desktop app | No user needs it yet. |
| Local model | It adds load to the development machine. |

## Consequences

- The reference code maps closely to ours, which speeds up learning.
- We write streaming, retries, tool calling and context limits ourselves.
- Every prompt, and every file the agent reads into a prompt, goes to OpenAI.
- Bun would load `.env` into each Bun process started in the project folder, tests included.
  `env = false` in `bunfig.toml` stops this, and only `bin/orthrus` loads the file, by name.
- Removing the key from a command's environment is still not enough for rule 4: a command can
  pass `--env-file=.env` or read the file. The threat model must close this before step 7.
- A second provider means a new adapter behind the same interface.
- The repository does not show Python.

## Rules from the first commit

1. The API key comes from the `OPENAI_API_KEY` environment variable and is read only by the
   server. On a development machine, a local `.env` file that Git ignores may set it. The key is
   never written to any other file, a log, an error message, a client or this repository.
2. Tests and CI use the fake model and need no key.
3. The server listens on loopback only and requires a token.
4. A command started by the agent does not receive the API key in its environment.
5. Set a spending limit on the key in the OpenAI account.
6. Learn design from OpenCode, and write our own code. If any code is copied, check its license
   first and keep the required notice.

## Build order

The steps, their checks and their state are in [the roadmap](../roadmap.md). What stays
decided here: each step is one pull request, done only when its check passes, and the web app
comes after the command line.

## Open items

- OpenAI API: step 1 uses the Responses API with `store: false`, because Chat Completions limits
  function calls with `gpt-6-luna` (owner, 2027-01-01; model ID found in the OpenAI
  documentation that day).
- Which files are never read or sent, such as `.env`: decide in the threat model before step 2.
- License for Orthrus: MIT is proposed.
- Deployment on the Cerberus platform: a separate decision record.
