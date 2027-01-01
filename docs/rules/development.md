# Development rules

Each agent that writes code obeys these rules. `/dev-rules` checks the result.

## Scope

1. Do only what the task says. Report other problems; do not fix them in the same change.
2. Follow the accepted ADRs. If the task needs a new decision, stop (see `docs/adr/README.md`).
3. Learn design from OpenCode and write our own code. Use no code from Cerberus.

## Safety

4. The API key follows the rules in `CLAUDE.md` and ADR 0002. Never read or print `.env`.
5. Error messages are our own text. Do not repeat an API, SDK or library message.
6. Remove terminal control characters from text that a model or another process sends.
7. A file or variable from the user's current folder must not run code or change settings in
   Orthrus.
8. No token, prompt or answer goes into a log or to disk, unless an ADR says so
   (saved chats: ADR 0004).

## Code

9. Fail closed: on unexpected input, stop and say so.
10. Match the files next to yours. Add a comment only for a reason that the code cannot show.
11. Pin exact package versions and commit `bun.lock`. Add a package only if the task names it.
12. Update the page in `docs/guide/` (and the README if needed) when the behaviour that a user sees
    changes.

## Done

13. `bun run verify` passes.
14. The report lists what you could not verify.
