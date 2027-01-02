# Background service

The service is a server in the background that holds the key and calls the model. `run`, `mini`
and the [full-screen chat](tui.md) start it when they need it. It does not start at login. The decision is
[ADR 0002](../adr/0002-background-service.md), and the limits of its protection are in
[the threat model](../threat-model.md).

## Start, status, stop

```sh
orthrus service start
orthrus service status
orthrus service stop
```

`stop` ends open answers. A service that hangs must be ended by hand.

## Automatic start

[`run`](run.md) and [`mini`](mini.md) send their messages through the service and say so on stderr.
The [full-screen chat](tui.md), started with `orthrus` alone, uses it in the same way.

- If no service runs, they start one. It stays until you run `orthrus service stop`.
- If the running service has other code than the command, they replace it, for example after you
  update Orthrus. Open answers of the old service end.
- If it cannot be started, they warn and call the model directly.

[`orthrus sessions`](sessions.md) starts it in the same way.

To turn this off and on again:

```sh
orthrus service set disabled true
orthrus service unset disabled
```

While it is off, `orthrus`, `run` and `mini` call the model directly and do not use the service, also not one
that you start by hand. The setting is the file `service.disabled` in the service folder.

## Manual and automatic start

| | By hand | Automatic |
|---|---|---|
| Who starts it | You, with `orthrus service start` | The first `run` or `mini` |
| What you see | `Started the service at <url> (process N).` | `Started the background service (process N).` |
| If it cannot start | The command fails with the reason | A warning or the reason, then a direct call |
| Old code | Stays until `stop`, or until the next `run` or `mini` | Replaced |

## After a change of the key

**A running service keeps the key it started with.** It is replaced when the code changes, not
when the key changes. After you change the key, run `orthrus service stop`. The service also keeps
the other variables of the shell that started it.

## How it is protected

- It listens on `127.0.0.1` only, on a random port, with a new token at each start.
- The address, process ID, token and version are in `service.json` in `$XDG_STATE_HOME/orthrus/`
  or `~/.local/state/orthrus/`. The folder must be yours with mode `0700` and the file `0600`.
- Before `orthrus` sends the token or your message, the service must prove that it knows the token.
  If it cannot, nothing is sent to it. After a crash, the next `run` or `mini` starts a new one.
- A program that runs as the same user can read `service.json` and `.env`, so it can use the
  service or the key.
- It writes no log, so it prints no reason when it ends after it has started.

## Troubleshooting

`N` stands for a process ID.

| Message | Meaning and what to do |
|---|---|
| `OPENAI_API_KEY is not set. ...` | Set the key; see [getting started](getting-started.md#the-api-key). |
| `Could not read the .env file of the Orthrus folder.` | The file is there but cannot be read. Check it. |
| `Could not set up the OpenAI client.` | The client for OpenAI could not be built. |
| `The session database could not be opened.` | Check the owner and mode of `sessions.db` in the service folder. A file made by newer code, or a damaged file, is also refused. |
| `The service folder or file is not safe to use. ...` | Check the owner and mode of the folder and of `service.json`. The same message appears if the file cannot be read as a registration. |
| `The service already runs (process N).` | Nothing to do. To restart, run `stop`, then `start`. |
| `Another service is starting, running or hung. ...` | Run `orthrus service status`. End a hung service by hand. |
| `The service did not start.` | No further reason is given. |
| `Interrupted. The service was not started.` | You stopped `start`. Run it again. |
| `Not running.` | No service is running. |
| `Not running. An old registration remains, which the next start replaces.` | The service ended without cleaning up. Run `orthrus service start`. |
| `The service does not answer; nothing was sent to it. ... Process ID: N` | A process still holds the lock. End it by hand. |
| `The service did not stop. ... Process ID: N` | End the process by hand. |
| `A service holds the lock but has no registration. It must be ended by hand.` | End that process by hand. |

From `run` and `mini`:

| Message | Meaning and what to do |
|---|---|
| `Replacing the background service, which runs other code.` | Normal after an update. |
| `Warning: the background service did not start. Calling the model directly.` | Run `orthrus service start` to see the reason. |
| `Warning: the background service could not be started or replaced. ...` | A service may hang. Run `orthrus service status`. |
| `Warning: the background service's folder or file is not safe to use. Calling the model directly.` | Check the owner and mode, as above. |
| `The background service did not prove itself; nothing was sent to it.` | The service stopped while `mini` was open. That message was not sent. Start `mini` again, or run `orthrus service start` and the open `mini` can continue. |
| `The background service refused the request (...).` | The number is the HTTP status. |
| `The service was stopped.` | `stop` ended the open answer. |
| `The response was interrupted before it finished.` | The answer is incomplete. |
