# ADR 0002: Background service

- Date: 2027-01-01
- Status: Accepted (owner, 2027-01-01)

## Context

`run` and `mini` each read the API key and call the model directly. Later sessions, tools and the
web app need one place that owns model access. A local server that holds the key must not be
usable by other users, web pages or a program that took its port.

## Decision

The target is one background server per user that owns model access (later also sessions and
tools). CLI commands are its clients. It uses Hono and Zod, as ADR 0001 states, and streams
replies. It is built in two pull requests:

1. `orthrus service start|status|stop`, started by hand only. `run` and `mini` use the service if
   it runs, and otherwise call the model directly, as now.
2. Clients start the service automatically. A running service from other code is replaced. The
   package version does not change between commits, so this version check needs an identifier
   that changes with the code. `orthrus service set disabled true` turns automatic use off, and
   `unset` turns it on again.

Network and trust:

- Listen on `127.0.0.1` only, on a random port, with a new random 32-byte token at each start.
- A registration file holds the URL, process ID, token and version. It is in
  `$XDG_STATE_HOME/orthrus/` or `~/.local/state/orthrus/` (folder `0700`, file `0600`).
- `bin/orthrus` stops loading `.env`. `src/server/model.ts` loads it by absolute path, only in the
  service process or for a direct call. A shell value wins. A client that uses the service does not
  load the key, but inherits one exported in the shell. This is done in the first pull request.
- Before a client sends the token or a prompt, it sends a random nonce. The server returns an HMAC,
  keyed with the token, of a fixed label, the nonce and its own listening port. The client checks it
  against the port it connected to, so a proof relayed from another port fails. The token goes only
  in a header.
- Start takes an exclusive lock and refuses if a proven service runs. The file is written
  atomically. A service removes only its own file. Start refuses a folder with another owner or
  wider permissions.
- The service starts with the same Bun protections as `bin/orthrus` and runs outside the caller's
  folder.
- Stop is an authenticated request, never a kill by process ID. Stop runs the challenge first and
  ends open streams. A hung service must be ended by hand.
- Accept only `Host: 127.0.0.1:<port>`, on every route including the challenge.
- Refuse a request with an `Origin` header. No CORS. Step 8 must revisit the `Origin` rule, because
  browsers send it on same-origin POST requests.
- Limit the request size. Log no prompt, answer, key or token.

Not in scope: stored sessions, other settings, `service restart`, start at login, remote access.

## Not chosen

| Option | Why not |
|---|---|
| Automatic start in the first PR | More failure cases: two starts at once, a stale file, old code still running. The owner wants to learn the manual form first. |
| Fixed port | It is a known target. |
| Unix socket | It would avoid the port and browser threats, but a browser cannot connect to one, and step 8 is a web app. |
| Kill by process ID | The ID can be reused. |
| Password set by the user | One more thing to store and leak. |

## Consequences

- The key stays in a long-running process until the service stops.
- A program that runs as the same user can read the registration file, and `.env`. This design
  does not protect against it.
- This amends ADR 0001: `bin/orthrus` no longer loads `.env`, and direct calls are an exception to
  rule 1.
- ADR 0001 records this in its `Amended` line.
- Roadmap step 3 is split. Its service half (3a) moves before step 2.
- Step 3a takes two pull requests, an exception to "each step is one pull request" in ADR 0001.
- Threats and protections are in [the threat model](../threat-model.md).
