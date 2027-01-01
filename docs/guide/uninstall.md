# Uninstall

```sh
orthrus uninstall --dry-run
orthrus uninstall
```

The first command shows what would be removed and changes nothing. The second shows the same,
asks you, and then does it. Only `y` or `yes` goes ahead.

| Removed | Kept |
|---|---|
| The running [background service](service.md), which is stopped first | The Orthrus folder |
| The service files, settings and **[saved chats](sessions.md)** in the state folder, and the folder if it is then empty | The `.env` file |
| The command links that `bun link` made to this Orthrus folder | Your Git work |

`--force`, or `-f`, does not ask. Without a terminal, such as in a script, it is required.

If the service cannot be stopped, nothing is removed. A state folder that is not safe to use is left
alone; `uninstall` then cannot stop a service, so end one that still runs by hand. A command link
that leads somewhere else is also left alone.

At the end, `uninstall` prints the steps to remove the Orthrus folder by hand. To install the
command again, run `bun link` in the Orthrus folder.
