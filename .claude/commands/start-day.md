---
description: Resume Orthrus work from the last checkpoint (read-only)
---

Orient for a new session. This command changes nothing: no file edit, no commit, no push, no
branch change.

1. Read `docs/checkpoint.md` and `docs/roadmap.md`.
2. Run `git status -sb`, `git log --oneline -10` and `gh pr list --state open`. If an
   `end-day-*` pull request is open, read its checkpoint and roadmap changes with
   `gh pr diff <number>`, use them as the latest state, and say that it is not merged.
3. Run `orthrus service status` if the command exists. A service that runs holds the API key.
4. If the checkpoint, the roadmap and Git disagree, say so. Do not pick one silently.
5. Report, in a few lines: the last work, open pull requests and their checks, and the proposed
   next actions from "Next up".
6. Ask the owner to confirm or change the plan. Start no work before the answer.
