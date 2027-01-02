# ADR 0006: External editor

- Date: 2027-01-02
- Status: Proposed

## Context

A long prompt is hard to write in an eight-line input. An editor is an outside program that runs
as the user, and the prompt must be on disk for it. The state folder of
[ADR 0002](0002-background-service.md) is there for private files;
[ADR 0004](0004-session-storage.md) covers only saved chats.

## Decision

- **Start.** `/editor` or a Ctrl+P menu entry, which keeps the typed draft (`/editor` typed starts
  empty). No new key. Not while an answer runs.
- **Program.** `VISUAL`, then `EDITOR`; a blank value counts as unset. If neither is set, show a
  note and start nothing.
- **Command.** Split on spaces and tabs, no shell. A value with a quote or backslash is refused.
  The program is an absolute path, or a bare name found through absolute `PATH` entries only; any
  other path is refused. A refused `VISUAL` does not fall back to `EDITOR`. The note does not repeat
  the value. The file's absolute path is the last argument.
- **File.** `mkdtemp` makes `editor-XXXXXX` (`0700`) in the state folder, holding `prompt.md`
  (`0600`, created exclusively). A missing state folder is made `0700`; an unsafe one starts
  nothing. The whole folder is deleted afterwards, also swap and backup files beside the prompt.
- **Environment.** All `OPENAI_*` variables are removed. The working folder and `PWD` are the
  private folder; `OLDPWD` is removed.
- **Terminal and signals.** Suspend the screen, run, resume. The editor stays in our process group,
  so Ctrl+Z and `fg` act on both. Ctrl+C and Ctrl+\ do not end Orthrus while the editor runs. On
  SIGTERM, SIGHUP or our own error: SIGTERM to the editor, SIGKILL after 2 seconds, delete the
  folder, then leave. Only the process that Orthrus started gets these signals.
- **Result.** On exit code 0 the file is read without following a link; it must be a regular file
  of this user, UTF-8, at most 1 MiB (mode `0600` is not required, editors replace the file).
  Control characters, except tab and newline, and one final newline are removed. Another exit code or a bad file keeps the
  old draft and shows a note. Keys and pastes are ignored for 200 ms after the return. Only Enter sends. For
  unchanged text, a note says that a window editor needs its wait option, such as `code --wait`.
- **Leftovers.** `orthrus uninstall` lists and removes them. There is no automatic sweep, because
  another editor may be open.

## Not chosen

| Option | Why not |
|---|---|
| `sh -c "$VISUAL file"` | Shell expansion, and a relative `PATH` lookup that we do not control |
| A temporary file in `/tmp` or the project | Tools or others may read it; project editor settings load |
| Built-in input only | Long prompts stay awkward |
| A new key | `/editor` and the menu are enough |
| Send on close | Text could be sent by accident |
| A sweep at start | Another editor may be open |

## Consequences

- The prompt is on disk in plain text while the editor runs, and after a crash until uninstall.
- Undo, history and swap files that the editor keeps elsewhere are not removed.
- The editor is trusted. It runs as the user and can read `.env` or the environment of the Orthrus
  process.
- An editor plugin that needs `OPENAI_API_KEY` does not get it.
- A window editor without its wait option returns at once, and its text is not used.
- A rejected result is deleted too. SIGTERM or SIGHUP, such as a closed terminal, also loses the
  edited text.
- A program that the editor started, or an editor window, can outlive the signals.
- `uninstall` also deletes the file of an editor that is open in another Orthrus. Close it first.
- A program path with spaces, or quoted arguments, needs a wrapper script
  that ends with `exec`.
- Threats and protections are in [the threat model](../threat-model.md).
