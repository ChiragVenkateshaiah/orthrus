---
description: Record today's Orthrus progress and open a pull request for it
---

Close the session so that `/start-day` can continue.

1. Find what really happened: recap the session, and check `git status -sb`,
   `git log --oneline` and `gh pr list --state all --limit 15`.
2. Fetch, and create the branch `end-day-YYYY-MM-DD` (today) from `origin/main`. If the working
   tree has changes, stop and ask first. If today's branch exists or another `end-day-*` pull
   request is open, stop and ask.
3. Update `docs/checkpoint.md`: add a dated entry (what was done, decisions, what is left), and
   rewrite "Next up". Describe the work, not the Git state, which goes stale.
4. Update the state column in `docs/roadmap.md`. Mark a step Done only when its work is merged
   on `main` and its check passes.
5. Check `README.md`, `docs/guide/` and the index `docs/README.md` against what is merged on
   `main`. Fix only what is false or missing.
6. The repository is public. Write no local path, email, key, token or account number.
7. Run `bun run verify`.
8. Commit only those files, push, and open a pull request. Do not merge it.
9. Report the changes, the pull request and its checks. State whether a service still runs.
