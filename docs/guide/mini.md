# orthrus mini

```sh
orthrus mini
```

A line-based chat in the terminal. Each message is sent with the earlier turns, so the model can
refer to them, and each one costs money. The token use of each turn goes to stderr. Chats are
saved on disk and can be continued; see [sessions](sessions.md). A turn that fails, is refused or
is stopped is not kept.

One request carries at most 100,000 characters of conversation: after that the oldest turns are no
longer sent, and `mini` says so once. A longer single message is not sent.

| Input | Effect |
|---|---|
| `/help` | List these |
| `/exit` | Leave |
| Ctrl-C | Stop the answer; clear the typed text; leave when the prompt is empty |
| Ctrl-D | Leave when the prompt is empty |
| Ctrl-L | Clear the screen |

Other input that starts with `/` is not sent. A pasted block of several lines is one message: its
line breaks show as `␤`. In a terminal with bracketed paste, nothing is sent until you press
Enter. Anything you type or paste while an answer streams is ignored.

## Piped input

With piped input, such as `printf 'one\ntwo\n' | orthrus mini`, **each line is a separate message
and a separate paid request**. The chat ends at the end of the input, or with exit code 1 at the
first failed answer. To send a whole file as one message, use [`orthrus run`](run.md).

## With the background service

`mini` sends its messages through the [background service](service.md), which it starts if needed,
and says so on stderr.

The model can read files in the folder you start it in; see [files](files.md).
