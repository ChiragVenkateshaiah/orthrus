# ADR 0003: File access for tools

- Date: 2027-01-02
- Status: Accepted (owner, 2027-01-02, in advance of the text)
- Amended: 2027-01-02 (owner): [ADR 0005](0005-search-tools.md) adds the list and search tools, and
  adds `.config/gcloud` and `.config/gh` to the files that are never read; the line shown for a
  search holds the start of the search text, which the model chose

## Context

Step 2 of [the roadmap](../roadmap.md) gives the model its first tool. A file that it reads goes to
OpenAI. A project can be hostile: its text can instruct the model, and its links can point outside.
The service runs outside the user's folder.

## Decision

- **Loop.** Our own loop runs in the service, or in the command's process for a direct call (the
  exception of [ADR 0002](0002-background-service.md)). It is the same code.
- **Project folder.** The real path of the folder where the command was started, with no search for
  a Git root. The client sends it with each request and the service checks it again. Tools are off
  in the home folder, in a folder above it and in a protected folder. Chat still works there.
- **Tool.** `read_file(path, start_line)` reads UTF-8 text. There is no list or search yet.
- **Limit.** The path is resolved with all links followed, and the result must be inside the
  project folder. Links that stay inside are allowed.
- **Never read**, by any name in the full path, ignoring case, before and after links are followed:
  - `.env*` and `*.env`, except `.env.example`
  - `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.kdbx`, `id_rsa*`, `id_dsa*`,
    `id_ecdsa*`, `id_ed25519*`
  - `.netrc`, `.npmrc`, `.pypirc`, `.pgpass`, `.git-credentials`, `.htpasswd`, `credentials`,
    `credentials.json`, `*.tfstate`, `*.tfstate.*`, `*.tfvars`
  - the folders `.git`, `.ssh`, `.aws`, `.azure`, `.gcloud`, `.gnupg`, `.kube`, `.docker`, and the
    state folder of Orthrus

  There is no override.
- **Asking.** A read inside the limit does not ask. Each call is shown. Editing and shell commands
  will need approval; their rules come with steps 6 and 7.
- **Limits.** A file of at most 1 MiB; 20,000 characters for each read; 100,000 characters of tool
  output and 10 model requests for each message.
- **Protocol.** A stream request takes an optional `folder`. A `tool` event holds the tool name,
  the target, whether it worked and a note in our own words. File contents, tool arguments and
  reasoning items never go to the client.
- **Model.** A strict function tool, one call at a time, `store: false`. Within one message, all
  output items are replayed unchanged. Later messages carry only the user text and the final
  answer, so the model reads a file again if it needs it.

## Not chosen

| Option | Why not |
|---|---|
| Loop in the client | The web app could not use it |
| Tools only with the service | `run` and `mini` would differ without it |
| Ask for each read | Users learn to approve everything |
| The Git root as the folder | It reads more than the user chose |
| `.gitignore` as the deny list | The project controls it |
| Scanning contents for secrets | It misses many and looks like a promise |
| File contents in later messages | Each message would pay for them again |

## Consequences

- `run` or `mini` in a project lets the model send its files to OpenAI without a question. The
  command says so at start.
- A secret in a file with an ordinary name, such as `config.json`, can be sent.
- One message can make 10 paid requests. The OpenAI SDK can send a failed request up to two more
  times.
- Hard links are not detected, because package managers use them.
- This closes the open item of [ADR 0001](0001-tech-stack-and-build-order.md) on files that are
  never read.
- Threats and protections are in [the threat model](../threat-model.md).
