# Checkpoint

`/end-day` writes this file and `/start-day` reads it. This repository is public.

## Next up

1. **First, before any feature:** fix the flaky test. On 2027-01-02 it was
   `SIGINT during start ends the service that is starting` (`test/service.test.ts`), once in CI:
   the service process was still alive after the wait of about 1 second. Find whether the test or
   the code is wrong, and do not weaken the test. A real fault here would leave a service running
   after Ctrl-C.
2. Get the owner's answer on the proposed design below (paths and uninstall). It is **not yet
   approved**; start no code before the answer.
   - `orthrus debug paths [name]`: `home`, `root`, `env` (the path only) and `state`. With no
     name, show all with labels. `db`, `config`, `cache` and `log` come when they exist.
   - `orthrus uninstall [--dry-run] [--force | -f]`: stop the service, remove the service files and
     the command link, and keep the Orthrus folder, `.env` and Git work, with printed steps for
     removing them by hand. Ask first; without a terminal, require `--force`.
   - Two pull requests, paths first. No new ADR is needed.
   - If approved, both come before automatic start; record that in the roadmap.
3. Step 3a, second pull request: automatic start of the service, with a version check and
   `orthrus service set disabled true` (ADR 0002). Then explain to the owner, with terminal
   steps, how manual and automatic start differ.
4. Then step 3b (stored sessions; write ADR 0004 first) or step 2 (file read tool; write ADR 0003
   and extend the threat model first). The owner chooses.

## Open questions

- A DeepSeek provider as a later choice, with the user's own key. It is not free: DeepSeek's
  pricing page lists a price per token (checked 2027-01-01).

## Not yet checked

- No result of an owner test of the background service is recorded, including a live call to
  OpenAI through it. The automated tests use a fake model.
- `mini`: the owner's recorded test did not include a multi-line paste or Ctrl-L.
- `/start-day` and `/test-rules` have not been run.
- The documentation site: its pages answered on the public address, but nobody has recorded a
  look at the layout in a browser.
- `npm audit` reported 8 problems (6 moderate, 2 high) in the build packages of `site/`. The
  offered fix has breaking changes and was not applied.
- Closing the terminal during `orthrus service start` may leave the service running.
- Tests and use are on Linux only.
- One test failed once on 2027-01-01 (1 of 125), then passed in 11 more runs. Its name was not
  captured, so it may or may not be the test in "Next up".

## History

### 2027-01-02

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
