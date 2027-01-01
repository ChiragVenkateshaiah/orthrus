import { satteri } from "@astrojs/markdown-satteri";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightLinksValidator from "starlight-links-validator";
import { docsUrlPlugin } from "./src/docs-url.mjs";

export default defineConfig({
  site: "https://chiragvenkateshaiah.github.io",
  base: "/orthrus",
  // Astro does not add the base to a redirect destination.
  redirects: { "/": "/orthrus/docs/" },
  markdown: { processor: satteri({ hastPlugins: [docsUrlPlugin] }) },
  integrations: [
    starlight({
      title: "Orthrus",
      editLink: { baseUrl: "https://github.com/ChiragVenkateshaiah/orthrus/edit/main/site/" },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/ChiragVenkateshaiah/orthrus",
        },
      ],
      // The only place for groups and order.
      sidebar: [
        { slug: "docs" },
        { slug: "docs/getting-started" },
        // By folder, so that a new page in docs/guide/ is listed without a change here.
        { label: "Guide", items: [{ autogenerate: { directory: "guide" } }] },
        { label: "Reference", items: [{ slug: "docs/reference/configuration" }] },
      ],
      plugins: [starlightLinksValidator()],
    }),
  ],
});
