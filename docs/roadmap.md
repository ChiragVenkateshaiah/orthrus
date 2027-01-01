# Roadmap

Each step is one pull request. A step is done only when its check passes.

On 2027-01-01 the owner decided to build two commands before step 2: `orthrus run` (one message)
and `orthrus mini` (a line-based chat). Both call the model directly, with no server. Tools come
later, and the terminal UI of step 4 is unchanged.

| Step | Build | Done when | State |
|---|---|---|---|
| 0 | Repository base: license, README, `.gitignore`, typecheck and test in CI, secret scanning | CI passes on an empty project | Done |
| 1 | Model interface, fake model, OpenAI adapter, and a command that sends one message | The command streams an answer; tests pass without a key | Done |
| 2 | Agent loop with one tool that reads a file, limited to the project folder | Tests show that paths and symbolic links outside the folder are refused, and the loop stops at its limit | Next |
| 3 | Server with token, streaming events and stored sessions | A session continues after a restart; a request with no token is refused | Not started |
| 4 | Terminal UI as a client of the server | A chat with tool output works from the keyboard | Not started |
| 5 | List and search tools | They obey the same folder limit as step 2 | Not started |
| 6 | File edit tool with a shown diff and approval | No file changes without approval | Not started |
| 7 | Shell tool with approval | The command is shown before it runs; it has a time limit and no API key | Not started |
| 8 | Web app | The web and terminal clients show the same session | Not started |

Extra, before step 2: `orthrus run` and `orthrus mini` are done.

Write a threat model before step 2. Extend it before steps 6, 7 and 8.
