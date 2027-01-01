# Orthrus

A coding agent console in TypeScript on Bun. Stack:
`docs/adr/0001-tech-stack-and-build-order.md`. Build order: `docs/roadmap.md`.

## Rules

1. The API key comes from the `OPENAI_API_KEY` environment variable and is read only by the
   server. On a development machine, a local `.env` file that Git ignores may set it. The key is
   never written to any other file, a log, an error message, a client or this repository.
2. Tests and CI use the fake model and need no key.
3. The server listens on loopback only and requires a token.
4. A command started by the agent does not receive the API key in its environment.
5. Set a spending limit on the key in the OpenAI account.
6. Learn design from OpenCode, and write our own code. If any code is copied, check its license
   first and keep the required notice.

## Work

- Follow the build order in `docs/roadmap.md`. Each step is one pull request, done only when its
  check passes.
- Follow `docs/adr/README.md` for when and how to write a decision record.
- The check command is `bun run verify`.
- Give each agent that writes code `docs/rules/development.md`, and each agent that writes tests
  `docs/rules/testing.md`.
- When a build task is finished, run `/dev-rules`. When a test task is finished, run
  `/test-rules`.
- Start a day with `/start-day` and end it with `/end-day`.
- Use no code from Cerberus.
- Pin exact versions and commit `bun.lock`.
- This repository is public.
