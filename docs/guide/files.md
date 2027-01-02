# Files

The model can list, search and read text files in the folder where you start `orthrus`, `run` or `mini`. **It does not ask
first, and what it reads goes to OpenAI.** The decisions are
[ADR 0003](../adr/0003-file-access-for-tools.md) and [ADR 0005](../adr/0005-search-tools.md).

```sh
cd my-project
orthrus run "What does the README say?"
```

`run` and `mini` say at the start which folder can be read, and the [full-screen chat](tui.md) shows
it on its top line. Each call is shown:

```text
The model can read files in /home/you/my-project; what it reads goes to OpenAI.
[search_files "TODO" in .: 3 matches in 40 files]
[read_file README.md: lines 1 to 12 of 12]
```

A search is for plain text and is case-sensitive. It skips `.git`, symbolic links, binary files,
files over 1 MiB, and `node_modules` unless the search starts there.

## What it cannot read

- Anything outside the folder, also through a symbolic link.
- Files that often hold secrets, such as `.env`, private keys, `credentials` files and the
  contents of `.git`, `.ssh`, `.config/gcloud` and `.config/gh`. ADR 0003 has the full list. `.env.example` can be read.
- Files over 1 MiB, and files that are not UTF-8 text.

A secret in a file with an ordinary name, such as `config.json`, can be read. Do not start Orthrus
where such files must stay private.

## Where it is off

In your home folder, in a folder above it and in a protected folder, there is no file reading.
Chat works there as before.

## Limits

One message can make at most 10 model requests, each of them paid, and read at most 100,000
characters. One list or search gives at most 200 names or 100 matches and stops after 5 seconds.
A result that is not complete says so. The model cannot change files or run commands yet.
