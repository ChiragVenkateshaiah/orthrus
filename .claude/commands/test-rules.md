---
description: Check finished tests against the testing rules
argument-hint: "<optional task or branch>"
---

Run this in the main session when a test task is finished. Scope: $ARGUMENTS (if empty, the test
changes of the current branch against `main`, including untracked files).

1. Read `docs/rules/testing.md` and the test changes.
2. Check each rule. Run `bun run verify` if its result is not known for these changes.
3. Report one line for each broken rule: rule number, file and line, and the fix. If none is
   broken, say so and name what you could not check, for example a guard that no test covers.

Do not edit files. The fixes go back to the agent that wrote the tests.
