# Threat model

Scope: only the background service of [ADR 0002](adr/0002-background-service.md) so far. Both
of its parts are built. Tools are added here before step 2 of [the roadmap](roadmap.md).

| Threat | Protection | What remains |
|---|---|---|
| Another local user calls the server or reads its token | Token required; registration file `0600` in a `0700` folder | They can find the port and connect, but requests are refused |
| A web page in the browser calls localhost, also by DNS rebinding | Token required; requests with an `Origin` header or a wrong `Host` header are refused; no CORS; random port | A page may still find that a port is open |
| A stale registration file, or another program on the old port | The server proves that it knows the token before the client sends the token or a prompt; stop is a request, not a kill | The impostor can stop the client from using the service. If the service stops between proof and request, a program that takes the port can get one prompt and a dead token. |
| A program that runs as the same user | None | It can read the registration file and `.env`, so it can use the service or the key |
| Key, token or prompt in logs or output | No prompt, answer, key or token is logged; `.env` is loaded only in the service process or for a direct call | The key stays in the service process until stop; a client inherits a key exported in the shell |
| `run` or `mini` starts the service, and it keeps the key after they end | Loopback and token as above; `service stop`; `service set disabled true` | The key stays in memory until stop, also if you did not start the service yourself |
| Oversized requests | Request size limit | Many small requests are not limited; the spending limit on the key caps the cost |
