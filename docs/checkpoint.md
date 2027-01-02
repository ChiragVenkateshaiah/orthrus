# Checkpoint

`/end-day` writes this file and `/start-day` reads it. This repository is public.

## Next up

1. Part B of the terminal UI plan: the editor. A long prompt is written in `VISUAL` or `EDITOR`,
   through a private temporary file, and the editor gets no API key in its environment. The
   program starts on the user's key press, so check rule 7 of the development rules and add
   threat model rows.
2. Then `/btw` side questions, which use the chat as context and save nothing. Session tabs after
   that.
3. The owner reads ADR 0003 and ADR 0004, which were accepted before they were read. A change needs
   a new ADR.

## Open questions

- A DeepSeek provider as a later choice, with the user's own key. It is not free: DeepSeek's
  pricing page lists a price per token (checked 2027-01-01).
- The OpenAI SDK sends a failed request up to two more times. Keep that, or turn it off so that 10
  requests are at most 10 attempts?

## Not yet checked

- Live: that a search leaves out the text of a protected file. The owner's search would not have
  matched the text of `.env`. Automated tests cover it.
- Live, with the real model: no output is recorded for `--continue` after `orthrus service stop`,
  or for the replacement of a service that runs older code. Automated tests cover both.
- `uninstall` was run with `--dry-run` only on a real `bun link` install.
- `mini`: the owner's recorded tests did not include a multi-line paste or Ctrl-L.
- `/dev-rules` and `/test-rules` were run on the chat screen, not on the sessions work, whose
  review covered the same rule files.
- The chat screen: text selection with the mouse, and a signal at the moment the screen opens.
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
- Review fixes: `uninstall` looks again before it removes anything; a read is shown with the file
  that was read; `mini` recounts saved turns after a late stop.
- Steps 2, 3a and 3b are merged, and the owner reported the terminal test as passed.
- ADR 0005 and step 5: `list_files` and `search_files`. `.config/gcloud` and `.config/gh` are never
  read. The terminal UI is planned in nine components (see the roadmap).
- The owner's test of step 5 passed on the real model: both tools were called, and `.env` was not
  in the list.
- Part B started. `orthrus` alone opens a full-screen chat (OpenTUI and SolidJS), then `/new`,
  `/sessions` and the `Ctrl+P` menu. The owner's terminal tests of both passed.
- Orthrus compiles its screen files itself, because the library's preload lets Babel run code of
  the current folder. The library's environment settings are removed before it loads.
- Review fixes: a held Delete key erased chats, so `y` now confirms; a click took the typing away
  from the input; an unexpected error could open a panel that saves a log in the current folder.
- The owner accepted four build packages that the task had not named, by merging them.
- The guide and the site were brought up to the full-screen chat.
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
