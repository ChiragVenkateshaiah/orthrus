# ADR 0005: Search tools

- Date: 2027-01-02
- Status: Accepted (owner, 2027-01-02)

## Context

The model can read only a file that someone names. A search can send lines from many files to
OpenAI in one call.

## Decision

- **Tools.** `list_files(path)` lists the names under a folder. `search_files(text, path)` returns
  matching lines with the file and line number.
- **Limit.** The project folder, the protected names and the "tools off" folders of
  [ADR 0003](0003-file-access-for-tools.md) apply. A call does not ask first; each one is shown. The
  shown line of a search holds the first 60 characters of the search text.
- **Protected folders.** `.config/gcloud` and `.config/gh`, which can hold login tokens, are never
  read or searched. This adds to the list of ADR 0003.
- **Plain text.** The search is not a regular expression, so a pattern cannot stall the service. It
  is case-sensitive.
- **Our own walk.** No new package and no outside program. Symbolic links are not followed.
- **Skipped.** `.git` always, and `node_modules` unless the call names it. Binary files and files over 1 MiB are not searched.
- **Limits.** 10,000 entries, 200 names or 100 matches, 200 characters of a line, 20,000 characters
  and 5 seconds for each call. A result that is cut says so.
- **Cost.** Results count toward the 100,000 characters and the 10 model requests of one message.

## Not chosen

| Option | Why not |
|---|---|
| ripgrep | An outside program to install and trust |
| Regular expressions | A pattern can stall the service; they can be added later |
| An index | It goes stale and stores file content |

## Consequences

- One call can send lines from many files.
- A secret in a file with an ordinary name can appear in a match.
- A large project gets partial results.
- Bun reads the names of one folder all at once, before the entry limit applies. A folder with
  millions of files can block the service for a short time and use memory.
- Threats and protections are in [the threat model](../threat-model.md).
