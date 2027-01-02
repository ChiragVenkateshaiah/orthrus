# Sessions

[`mini`](mini.md) saves each chat, so that you can go on with it later.

```sh
orthrus mini --continue
orthrus mini --continue <id>
orthrus sessions list
orthrus sessions delete <id>
```

A stop with Ctrl-C at the very end of an answer can come after the turn was saved. It is then kept,
and `mini` says so at your next message.

Without an ID, `--continue`, or `-c`, takes the latest chat of the folder that you are in. The ID
is printed after the first saved answer. A new chat that you leave without one says
`Nothing was saved.` A chat opens only in the folder where it was made.
Chats made where file reading is off share one group and open in any such folder.

## What is saved

**Your messages and the answers, in plain text**, in `sessions.db` in the folder of the
[background service](service.md). `orthrus debug paths db` shows the path. The decision is
[ADR 0004](../adr/0004-session-storage.md).

Not saved: `run` messages, turns that failed or that you stopped, the content of files that the
model read, and your key. An answer can still quote a file.

A chat is kept until you delete it. [`uninstall`](uninstall.md) deletes all of them.

## Only with the service

Chats are saved only when `mini` uses the background service. When it calls the model directly, for
example after `orthrus service set disabled true`, it says that the chat is not saved. The
`sessions` commands need the service too, and so a key.
