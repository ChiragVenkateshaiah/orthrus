# ADR 0004: Session storage

- Date: 2027-01-02
- Status: Accepted (owner, 2027-01-02, in advance of the text)

## Context

`mini` loses its history when it ends. [ADR 0001](0001-tech-stack-and-build-order.md) chose
`bun:sqlite`. Prompts on disk are private data, and storing them needs a decision.

## Decision

- **Place.** `sessions.db` in the state folder of [ADR 0002](0002-background-service.md). The file
  is `0600`, owned by the user and not a link. Otherwise the service does not start.
- **Writer.** Only the service opens it, while it holds its lock.
- **Stored.** For `mini`: the session ID, the project folder, the times and each completed turn
  (the user's text and the final answer).
- **Not stored.** `run` messages, direct calls, failed or stopped turns, file contents, tool calls,
  reasoning items, the key and tokens.
- **Schema.** Two tables, `session` and `turn`, with `user_version = 1`. Another version is
  refused.
- **Saving.** The client sends its history as before, with the session ID and the number of stored
  turns that it knows. A different number is refused, so two clients cannot mix turns and a deleted
  session does not return. A turn is saved before its answer is reported complete, so a stop at
  that moment keeps the turn.
- **Commands.** `orthrus mini --continue [id]`, `orthrus sessions list` and
  `orthrus sessions delete <id>`. Without an ID, `--continue` takes the latest session of the
  current folder. A session opens only in its own folder. Sessions made where file reading is off
  share one group.
- **Life.** Kept until deleted. `orthrus uninstall` removes the file with the service files.

## Not chosen

| Option | Why not |
|---|---|
| The command writes the file | Several writers, and it would have to move for the web app |
| JSON files | Atomic updates by hand; ADR 0001 chose SQLite |
| Encryption | The key would sit beside the file |
| Automatic expiry | A user could lose a chat without knowing |
| Saving `run` | One message has nothing to continue |
| Storing file contents | They are private and would be stale |

## Consequences

- Prompts and answers stay on disk in plain text. An answer can quote a project file. Programs of
  the same user and backups can read them.
- Deleted rows are overwritten, but not copies in backups or old disk blocks.
- The session commands need a service that can start, so they need a key. `uninstall` does not.
- `uninstall --force` deletes saved chats without a question.
- After a change of the schema, older code refuses the file.
