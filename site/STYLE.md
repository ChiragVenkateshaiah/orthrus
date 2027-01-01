# Docs style

## Guide pages

`docs/guide/*.md` is the only source of the guide. Edit those files, never the generated copies.
`scripts/sync-guide.mjs` runs before `npm run build` and `npm run dev` and writes
`getting-started.md` and `guide/<name>.md` under `src/content/docs/`, which Git ignores.
`astro dev` does not run it again when a file in `docs/guide/` changes: run
`node scripts/sync-guide.mjs`, or restart the dev server.

- Put only `.md` files directly in `docs/guide/`. Use fenced code blocks, not indented ones.
- The H1 becomes the title. A file without one fails the build.
- Write links as paths relative to the file, as GitHub reads them. A link to another guide page
  becomes its site URL, and a link to any other file in the repository goes to GitHub. A missing
  target fails the build.
- A shell fence with no title gets `title="Terminal"`.
- The Guide group of the sidebar lists the `guide/` folder, so a new page appears by itself. Its
  order is `ORDER` in the script.

## URLs

A file path under `src/content/docs/` becomes its URL under `docs/`:
`cli/config.mdx` is `/orthrus/docs/cli/config/`, and `index.mdx` is `/orthrus/docs/`.
Do not add a `docs/` folder or a `slug` field. Use lowercase file names with hyphens.

## Page structure

- One concept per page, with H2 and H3 headings.
- Blocks of one to three sentences, with a concrete example after each concept.
- Groups and order are set in `sidebar` in `astro.config.mjs`. Add each new hand-written page there.

## Frontmatter

Every hand-written page has `title` and `description`. Generated pages have no description.

## Code blocks

Every fence has a language. A file or a command also has a title, such as
`title="bunfig.toml"` or `title="Terminal"`.

## Examples and facts

Examples must work with the repository as it is. Label what is planned and not built.
If a fact is unknown, write "TODO: confirm". Never put a real key or token in an example.

## Links

In hand-written pages, internal links include the base and `docs/`, for example `/orthrus/docs/getting-started/`.
The build fails on a broken internal link.

## Components

Use `Tabs` for alternatives, `CardGrid` with `LinkCard` for next pages, `Steps` for a sequence and
`Aside` for a warning or a note. Use a component only where it helps.

## Writing

Use your own words. Copy no text, code or assets from another project.
