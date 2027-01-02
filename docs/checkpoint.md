# Checkpoint

`/end-day` writes this file and `/start-day` reads it. This repository is public.

## Next up

1. The owner tests pull requests #13 to #19 in the terminal, then merges them in that order. Each
   one is stacked on the one before it.
2. Close pull request #12 after #19 is merged: #19 contains its commits.
3. Then choose step 4 (terminal UI) or step 5 (list and search tools).

## Open questions

- A DeepSeek provider as a later choice, with the user's own key. It is not free: DeepSeek's
  pricing page lists a price per token (checked 2027-01-01).
- Add `gcloud` and `hosts.yml` to the protected names of ADR 0003? Starting Orthrus in `~/.config`
  lets the model read them. It changes an accepted ADR, so it needs the owner.
- The OpenAI SDK sends a failed request up to two more times. Keep that, or turn it off so that 10
  requests are at most 10 attempts?

## Not yet checked

- Live, with the real model: `--continue` after `orthrus service stop`, and a multi-line paste in
  `mini`, have not been tried.
- `uninstall` was run with `--dry-run` only on a real `bun link` install.
- ADR 0003 and ADR 0004 were marked Accepted before the owner read them.
- `mini`: the owner's recorded test did not include a multi-line paste or Ctrl-L.
- `/test-rules` has not been run.
- The documentation site: nobody has recorded a look at the layout in a browser.
- `npm audit` reported 8 problems (6 moderate, 2 high) in the build packages of `site/`. The
  offered fix has breaking changes and was not applied.
- Closing the terminal during `orthrus service start` may leave the service running.
- Tests and use are on Linux only.

## History

### 2027-01-02

- Fixed the flaky test: its helper did not count state `X` of `/proc/<pid>/stat` as ended.
- `orthrus debug paths`, `orthrus uninstall` and the automatic start of the service (step 3a done).
- ADR 0003 and step 2: the agent reads files in the project folder.
- ADR 0004 and step 3b: `mini` chats are saved and can be continued.
- The owner's terminal test passed on the real model: manual and automatic start of the service, a
  file read by the tool, the refusal of `.env`, a direct call with automatic use off, a saved chat
  that `mini --continue` continued, `debug paths` and `uninstall --dry-run`.
- A documentation site with Astro Starlight in `site/`, published to GitHub Pages at
  <https://chiragvenkateshaiah.github.io/orthrus/docs/>. The first deploy passed.
- Decided: `docs/guide/` stays the only source of the guide, and the site build makes its pages
  from it. The overview and configuration pages of the site are written by hand.
- Decided: the site uses npm with its own lockfile, not Bun. Pages are served under `/docs/`.
- The Docs workflow builds on pull requests and deploys only from `main`. It has path filters, so
  do not make it a required check.
- Left: when behaviour that a user sees changes, check the two hand-written site pages too. No
  rule asks for this yet.

### 2027-01-01

- Build steps 0 and 1: repository base with CI and secret scanning, protected `main`, model
  interface, fake model and the OpenAI adapter with `gpt-6-luna`.
- `orthrus run` and `orthrus mini`, with a launcher that ignores settings in the current folder.
- ADR rules, roadmap, threat model for the service, and ADR 0002 (background service, accepted).
- Step 3a, first pull request: `orthrus service start|status|stop`.
- `/start-day`, `/end-day`, `/dev-rules`, `/test-rules`, the rule files and the user guide.
- Decided: each user brings their own key; a private gateway for testers on the Cerberus platform
  comes later. A local `.env` file may hold the key.
