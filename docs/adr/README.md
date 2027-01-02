# Decision records

An ADR (architecture decision record) says what we chose and why.

## When to write one

Write an ADR if one of these is true:

- It is expensive to change later, such as a storage format or a server protocol.
- It changes what is trusted or exposed: the key, file access or shell commands.
- It adds a standing cost or a new outside service.
- It changes a decision in an accepted ADR.

Do not write one for a bug fix, a refactor, a document, or a feature that follows an accepted
decision.

## Where things go

| What | Where |
|---|---|
| Why we chose | `docs/adr/` |
| Features, order and state | [`docs/roadmap.md`](../roadmap.md) |
| Threats and protections | [`docs/threat-model.md`](../threat-model.md) |
| How to use Orthrus | [`docs/guide/`](../guide/getting-started.md) |

## Rules

- One decision per ADR, about one page.
- Write it before the code.
- Each plan states "ADR needed: yes or no, and why".
- A new ADR starts as `Proposed`. Only the owner makes it `Accepted`.
- Correct a wrong fact in place, with a dated line.
- A changed decision gets a new ADR. Mark the old one `Superseded`.

## Format

Name the file `NNNN-short-title.md`, with the next free number. Use these headings:

- **Context**: the problem and what limits the choice.
- **Decision**: what we chose.
- **Not chosen**: the other options and why not.
- **Consequences**: what follows, good and bad.

## Expected

- 0002, before step 3a: the background service. Accepted.
- 0003, before step 2: what tools can read and do, and when they ask. Accepted.
- 0004, before step 3b: session storage. Accepted.
- 0005, before step 5: search tools. Accepted.
- 0006: external editor. Proposed.
- Later: deployment on the Cerberus platform.
