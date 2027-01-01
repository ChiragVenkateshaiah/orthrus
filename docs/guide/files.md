# Files

The model can read text files in the folder where you start `run` or `mini`. **It does not ask
first, and what it reads goes to OpenAI.** The decision is
[ADR 0003](../adr/0003-file-access-for-tools.md).

```sh
cd my-project
orthrus run "What does the README say?"
```

Both commands say at the start which folder can be read, and show each read:

```text
The model can read files in /home/you/my-project; what it reads goes to OpenAI.
[read_file README.md: lines 1 to 12 of 12]
```

## What it cannot read

- Anything outside the folder, also through a symbolic link.
- Files that often hold secrets, such as `.env`, private keys, `credentials` files and the
  contents of `.git` and `.ssh`. The ADR has the full list. `.env.example` can be read.
- Files over 1 MiB, and files that are not UTF-8 text.

A secret in a file with an ordinary name, such as `config.json`, can be read. Do not start Orthrus
where such files must stay private.

## Where it is off

In your home folder, in a folder above it and in a protected folder, there is no file reading.
Chat works there as before.

## Limits

One message can make at most 10 model requests, each of them paid, and read at most 100,000
characters. It can only read: it cannot list, search, change files or run commands yet.
