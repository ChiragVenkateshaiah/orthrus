---
description: Check finished code against the development rules
argument-hint: "<optional task or branch>"
---

Run this in the main session when a build task is finished, before tests and review are
reported. Scope: $ARGUMENTS (if empty, the changes of the current branch against `main`,
including untracked files, but not `.claude/worktrees/`).

1. Read `docs/rules/development.md` and the changes.
2. Check each rule. Run `bun run verify` if its result is not known for these changes.
3. Report one line for each broken rule: rule number, file and line, and the fix. If none is
   broken, say so and name what you could not check.

Do not edit files. The fixes go back to the agent that wrote the code.
