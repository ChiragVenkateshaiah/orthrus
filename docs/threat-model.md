# Threat model

Scope: the background service of [ADR 0002](adr/0002-background-service.md) and the file tools
of [ADR 0003](adr/0003-file-access-for-tools.md) and [ADR 0005](adr/0005-search-tools.md), steps 2
and 5 of [the roadmap](roadmap.md).
Extend this page before steps 6, 7 and 8.

## Background service

| Threat | Protection | What remains |
|---|---|---|
| Another local user calls the server or reads its token | Token required; registration file `0600` in a `0700` folder | They can find the port and connect, but requests are refused |
| A web page in the browser calls localhost, also by DNS rebinding | Token required; requests with an `Origin` header or a wrong `Host` header are refused; no CORS; random port | A page may still find that a port is open |
| A stale registration file, or another program on the old port | The server proves that it knows the token before the client sends the token or a prompt; stop is a request, not a kill | The impostor can stop the client from using the service. If the service stops between proof and request, a program that takes the port can get one prompt and a dead token. |
| A program that runs as the same user | None | It can read the registration file and `.env`, so it can use the service or the key |
| Key, token or prompt in logs or output | No prompt, answer, key or token is logged; `.env` is loaded only in the service process or for a direct call | The key stays in the service process until stop; a client inherits a key exported in the shell |
| `run` or `mini` starts the service, and it keeps the key after they end | Loopback and token as above; `service stop`; `service set disabled true` | The key stays in memory until stop, also if you did not start the service yourself |
| Oversized requests | Request size limit | Many small requests are not limited; the spending limit on the key caps the cost |

## File read tool

The model, and every file in a project, can be hostile. Each file that is read goes to OpenAI.

| Threat | Protection | What remains |
|---|---|---|
| The model asks for a file outside the project, by `..`, an absolute path or a symbolic link | Links are followed first, and the real path must be inside the project folder | A hard link inside the project is not detected. A program of the same user can change a folder between the check and the read. |
| The model asks for a file with secrets | Protected names are refused, also through a link, with no override; the list is in ADR 0003 | A secret in a file with an ordinary name can be read |
| Orthrus is started in a folder that is too wide | Tools are off in the home folder and above it, and in protected folders | Any other folder is accepted, such as one that holds many projects |
| Text in a file instructs the model | The tool only reads, inside the limit; there is no network, edit or shell tool; the model is told that files are data | The model can obey, read other permitted files and give a false answer |
| A path or an answer holds terminal control characters | They are removed before printing | Misleading plain text |
| A device, a pipe or a very large file blocks the service | Regular files only, opened without waiting; 1 MiB limit | A stalled network or FUSE mount can block the service |
| The model never stops calling the tool | 10 model requests and 100,000 characters of tool output for each message | Each message can cost up to 10 requests; the spending limit on the key caps the total |
| The user does not know what was sent | The folder is named at start and each call is shown | The file text itself is not shown |

## List and search tools

[ADR 0005](adr/0005-search-tools.md), step 5. The rows above apply to these tools too.

| Threat | Protection | What remains |
|---|---|---|
| A search sends lines of many files | Protected names are left out; 100 matches and 20,000 characters for each call; each call is shown | A secret in a file with an ordinary name can appear in a match |
| A link leads a walk outside the project | Links are not followed or listed; each file is checked again before it is searched | A program of the same user can change a folder during the walk |
| A huge folder or file stalls the service | 10,000 entries and 5 seconds for each call; the walk lets other work run; 1 MiB for each file | One folder on a stalled network or FUSE mount can block the service. Bun reads the names of one folder all at once, before the entry limit, so a folder with millions of files can block it for a short time and use memory. |
| A pattern that takes very long | Plain text only | None known |
| A file name holds instructions or control characters | The model is told that names are data; line breaks are removed; the shown line is cleaned | The model can obey a name |

## Terminal UI

[Part B of the roadmap](roadmap.md). It is a client like `mini`, and the rows above apply.

| Threat | Protection | What remains |
|---|---|---|
| The build step of the screen runs code of the current folder | Orthrus compiles its screen files itself. Babel reads no settings file and looks for targets only in the Orthrus folder; a test starts the command in a hostile folder | A new version of the UI packages can add a lookup; versions are pinned |
| Text of the model or a file controls the terminal | Control characters are removed before text is shown | An error in the UI library's drawing |
| Environment settings of the UI library load a native library of the current folder, or log typed text into it | `OPENTUI_` and `OTUI_` variables are removed before the library is loaded | None known |
| The UI library writes into the current folder | Its console overlay, which can save a log there, stays shut | None known |
| An unexpected error leaves a raw message or a broken terminal | Our own handlers close the screen and print a fixed message | A crash of the native library cannot be caught |
| A native library of the UI package is replaced | It comes from the pinned package; Bun runs no install scripts for it | A program of the same user can change installed files |

External editor ([ADR 0006](adr/0006-external-editor.md)), planned, not yet built:

| Threat | Protection | What remains |
|---|---|---|
| The editor or its plugins get the API key | `OPENAI_*` variables are removed from its environment | It runs as the user and can read `.env` or the environment of Orthrus |
| The project supplies the editor program or its settings | No shell; absolute program or absolute `PATH` entries only; it starts in a private folder | An absolute `PATH` entry or `VISUAL` that the user points into a project |
| The prompt file is read by a tool or another user, or stays on disk | `0700` folder and `0600` file in the protected state folder; deleted afterwards; uninstall removes leftovers | A crash leaves it; editor copies elsewhere; programs of the same user |
| Text from the editor controls the terminal or is sent by accident | Control characters are removed; keys are ignored briefly after the return; only Enter sends | None known |
| A signal leaves the file, the editor or a broken terminal | The editor is ended, the folder deleted and the terminal restored | SIGKILL or a native crash; a program that the editor started, such as from a wrapper without `exec`, or an editor window |

## Stored sessions

[ADR 0004](adr/0004-session-storage.md), step 3b.

| Threat | Protection | What remains |
|---|---|---|
| Another local user reads the chats | File `0600` in a `0700` folder; refused if wider | An administrator and backups can read them |
| The model reads stored chats | The state folder is protected from tools | None known |
| Deleted chats are recovered | `secure_delete` overwrites the rows | Backups and old disk blocks |
| Two clients mix their turns, or a deleted chat returns | The client states how many turns it knows; a mismatch is refused | None known |
| A program of the same user reads the chats | None | It can read everything, in plain text |
