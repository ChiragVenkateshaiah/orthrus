# Background service

The service is a server in the background that holds the key and calls the model. You start and
stop it by hand. It is not started automatically, and it does not start at login. The decision is
[ADR 0002](../adr/0002-background-service.md), and the limits of its protection are in
[the threat model](../threat-model.md).

## Start, status, stop

```sh
orthrus service start
orthrus service status
orthrus service stop
```

`stop` ends open answers. A service that hangs must be ended by hand.

## What uses it

While it runs, [`run`](run.md) and [`mini`](mini.md) send their messages through it and say so on
stderr. Otherwise they call the model directly.

## Old code until restarted

**A running service keeps the code and the key it started with.** After you update Orthrus or
change the key, run `orthrus service stop` and then `orthrus service start`.

## How it is protected

- It listens on `127.0.0.1` only, on a random port, with a new token at each start.
- The address, process ID, token and version are in `service.json` in `$XDG_STATE_HOME/orthrus/`
  or `~/.local/state/orthrus/`. The folder must be yours with mode `0700` and the file `0600`.
- Before `orthrus` sends the token or your message, the service must prove that it knows the token.
  If it cannot, `run` and `mini` warn and call the model directly. After a crash the warning stays
  until the next `orthrus service start`.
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
| `Warning: the registered background service did not answer its challenge. Calling the model directly.` | After a crash this stays until the next `orthrus service start`. |
| `Warning: the background service's folder or file is not safe to use. Calling the model directly.` | Check the owner and mode, as above. |
| `The background service did not prove itself; nothing was sent to it.` | The service stopped while `mini` was open. That message was not sent. Run `orthrus service start` and the open `mini` can continue, or start `mini` again to call the model directly. |
| `The background service refused the request (...).` | The number is the HTTP status. |
| `The service was stopped.` | `stop` ended the open answer. |
| `The response was interrupted before it finished.` | The answer is incomplete. |
