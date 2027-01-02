# Threat model

Scope: the background service of [ADR 0002](adr/0002-background-service.md) and the file read tool
of [ADR 0003](adr/0003-file-access-for-tools.md). The tool is step 2 of [the roadmap](roadmap.md).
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

## Stored sessions

[ADR 0004](adr/0004-session-storage.md), step 3b.

| Threat | Protection | What remains |
|---|---|---|
| Another local user reads the chats | File `0600` in a `0700` folder; refused if wider | An administrator and backups can read them |
| The model reads stored chats | The state folder is protected from tools | None known |
| Deleted chats are recovered | `secure_delete` overwrites the rows | Backups and old disk blocks |
| Two clients mix their turns, or a deleted chat returns | The client states how many turns it knows; a mismatch is refused | None known |
| A program of the same user reads the chats | None | It can read everything, in plain text |
