# Paths

```sh
orthrus debug paths
```

This shows where Orthrus and its files are. It prints paths only: it reads no file, and it does not
say whether a path exists.

| Name | What it is |
|---|---|
| `home` | Your home folder |
| `root` | The Orthrus folder |
| `env` | The `.env` file of Orthrus; only the path, never its content |
| `state` | The folder of the [background service](service.md) |
| `db` | The database of the [saved chats](sessions.md) |

Add a name to print that path alone, for use in a command:

```sh
ls -la "$(orthrus debug paths state)"
```
