# orthrus run

```sh
orthrus run "Say hello"
```

`run` sends the remaining words as one message. The answer streams to the terminal; Ctrl-C stops
it. The token use goes to stderr. The call costs money on your OpenAI account.

Put `--` before a message that starts with a dash: `orthrus run -- "-x"`.

If the [background service](service.md) runs, `run` sends the message through it and says so on
stderr. Otherwise it calls the model directly.
