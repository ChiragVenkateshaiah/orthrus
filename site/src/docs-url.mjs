// A file path under src/content/docs/ becomes its URL under docs/.

/** Route ID for a file, for example `reference/configuration.mdx` gives `docs/reference/configuration`. */
export function docsId(file) {
  const path = file.replace(/\.\w+$/, "").replace(/(^|\/)index$/, "");
  return path ? `docs/${path}` : "docs";
}

// starlight-links-validator names each page by its file path, not by its route ID. It does read a
// `slug` from the Markdown frontmatter, so this plugin sets one before the validator runs.
export const docsUrlPlugin = {
  name: "orthrus-docs-url",
  before(_root, ctx) {
    const file = ctx.fileURL?.pathname.split("/src/content/docs/")[1];
    const frontmatter = ctx.data.astro?.frontmatter;
    if (file && frontmatter) frontmatter.slug = docsId(file);
  },
};
