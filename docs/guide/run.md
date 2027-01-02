# orthrus run

```sh
orthrus run "Say hello"
```

`run` sends the remaining words as one message. The answer streams to the terminal; Ctrl-C stops
it. The token use goes to stderr. The call costs money on your OpenAI account.

Put `--` before a message that starts with a dash: `orthrus run -- "-x"`.

`run` sends the message through the [background service](service.md), which it starts if needed,
and says so on stderr.

The model can read files in the folder you start it in; see [files](files.md).
