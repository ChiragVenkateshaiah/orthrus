# Roadmap

Each step is one pull request. A step is done only when its check passes.

On 2027-01-01 the owner decided to build two commands before step 2: `orthrus run` (one message)
and `orthrus mini` (a line-based chat). Both call the model directly, with no server. Tools come
later, and the terminal UI of step 4 is unchanged.

On 2027-01-01 the owner also decided to build the background service
([ADR 0002](adr/0002-background-service.md)) before step 2. Step 3 is split into 3a and 3b. Step
3a takes two pull requests.

| Step | Build | Done when | State |
|---|---|---|---|
| 0 | Repository base: license, README, `.gitignore`, typecheck and test in CI, secret scanning | CI passes on an empty project | Done |
| 1 | Model interface, fake model, OpenAI adapter, and a command that sends one message | The command streams an answer; tests pass without a key | Done |
| 3a | Server with token and streaming events, run as a background service | A request with no token is refused; `orthrus service start`, `status` and `stop` work; then clients start it automatically, replace old code, and `service set disabled true` works | Done |
| 2 | Agent loop with one tool that reads a file, limited to the project folder | Tests show that paths and symbolic links outside the folder are refused, and the loop stops at its limit | Done |
| 3b | Stored sessions | A session continues after a restart | Done |
| 4 | Terminal UI as a client of the server | A chat with tool output works from the keyboard | Started |
| 5 | List and search tools | They obey the same folder limit as step 2 | Done |
| 6 | File edit tool with a shown diff and approval | No file changes without approval | Not started |
| 7 | Shell tool with approval | The command is shown before it runs; it has a time limit and no API key | Not started |
| 8 | Web app | The web and terminal clients show the same session | Not started |

Extra, before step 2: `orthrus run` and `orthrus mini` are done.

## Terminal UI plan

The owner decided on 2027-01-02 to build the UI in nine components, learned from the
[OpenCode TUI](https://opencode.ai/docs/cli/tui/), with our own code. Step 4 is split, and each part
is one or more pull requests, in this order:

| Part | Build | State |
|---|---|---|
| A | Search tools (step 5), which `@` files need | Done |
| B | UI base: chat screen with tool lines, commands and a palette, sessions, editor, side questions (`/btw`) | Started: the chat screen, commands, sessions and side questions |
| C | Context and projects: `@file` with line ranges, recent projects | Not started |
| D | Models and history: a list of models, then `/undo` and `/redo` of messages. Each needs an ADR. | Not started |
| E | Shell: `!command`. Needs an ADR and a threat model. | Not started |
| F | File revert with `/undo`, after step 6 | Not started |

`run` and `mini` stay. Not planned: Git worktrees, build and plan agents, and queued messages.

## Checks and limits

Write a threat model before step 2. Extend it before steps 6, 7 and 8.

## Later

Each of these needs its own decision record before any code.

- A private model gateway for a few invited testers, on the Cerberus AWS platform (owner,
  2027-01-01). It needs a hard spending limit, one token for each person and a threat model.
  Until then each user brings their own key.
