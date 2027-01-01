# Testing rules

Each agent that writes tests obeys these rules. `/test-rules` checks the result.

## Never

1. Call OpenAI or another paid service. Use the fake model or a fake `fetch`.
2. Read the real `.env`, or run a command that loads it. Use a temporary copy and a dummy key.
3. Touch the real state folder or home folder. Set temporary `HOME` and `XDG_STATE_HOME`.
4. Weaken a test to make it pass. Report which one is wrong, the test or the code.
5. Commit a private key, a token or a certificate, also not as a test value.

## Always

6. Test the failure and hostile cases, not only success.
7. Show that each safety test fails when its protection is removed (in a temporary copy).
8. Stop only the processes that the test started, by process ID.
9. Delete only the exact temporary paths that the test made. No wildcards.
10. Test terminal behaviour in a pseudo-terminal when the change reads keys or signals.
11. Run `bun run verify` and report the result, and what was not tested.
