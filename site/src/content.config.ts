import { defineCollection } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { docsId } from "./docs-url.mjs";

export const collections = {
  docs: defineCollection({
    loader: docsLoader({ generateId: ({ entry }) => docsId(entry) }),
    // Frontmatter: `title` is required and `description` is optional. docsSchema() defines both.
    schema: docsSchema(),
  }),
};
