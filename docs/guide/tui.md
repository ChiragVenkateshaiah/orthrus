# orthrus

```sh
orthrus
```

A full-screen chat in the terminal. It needs a terminal: with piped input or output, `orthrus`
prints the help. The top line says which folder the model can read and whether the chat is saved.
Each message is sent with the earlier turns, and each one costs money.

The screen shows your messages, the answers as they arrive, each tool call and the token use. Chats
are saved and listed like those of [`mini`](mini.md); see [sessions](sessions.md). When you leave,
the screen closes and its text is gone. To go on with a saved chat, type `/sessions` the next time,
or use `orthrus mini --continue`.

| Input | Effect |
|---|---|
| Enter | Send the message |
| `/new` | Start a new chat |
| `/sessions` | List the saved chats of this folder; Enter opens one; Delete or Ctrl+D, then `y`, deletes it |
| Ctrl+P | Command menu |
| Alt+Enter or Ctrl+J | New line |
| `/help` | List these |
| `/exit` | Leave |
| Esc | Stop the answer |
| Ctrl+C | Stop the answer; clear the typed text; leave when it is empty |
| Ctrl+D | Leave when the typed text is empty |
| PageUp, PageDown, mouse wheel | Scroll |

In a terminal that marks pastes (bracketed paste), a pasted block of several lines is one message,
and nothing is sent until you press Enter. In another terminal each pasted line is sent. While an
answer arrives you can type, but nothing is sent.

A chat that you delete while it is on the screen is replaced by a new one. Chats are saved only with
the background service, as for `mini`.

It is early. There is no editor and no side questions yet; see the [roadmap](../roadmap.md).
