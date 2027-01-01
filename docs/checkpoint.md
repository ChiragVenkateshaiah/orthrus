# Checkpoint

`/end-day` writes this file and `/start-day` reads it. This repository is public.

## Next up

1. Build step 3a, second pull request: automatic start of the service, with a version check and
   `orthrus service set disabled true` (ADR 0002). Then explain to the owner, with terminal
   steps, how manual and automatic start differ.
2. Then build step 3b (stored sessions; write ADR 0004 first) or step 2 (file read tool; write
   ADR 0003 and extend the threat model first). The owner chooses.

## Open questions

- A DeepSeek provider as a later choice, with the user's own key.

## History

### 2027-01-01

- Build steps 0 and 1: repository base, model interface, OpenAI adapter with `gpt-6-luna`.
- `orthrus run` and `orthrus mini`.
- ADR rules, roadmap and ADR 0002 (background service).
- Step 3a, first pull request: `orthrus service start|status|stop`.
- Decided: each user brings their own key; a private gateway for testers comes later.
