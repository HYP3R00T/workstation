import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { satteri } from "@astrojs/markdown-satteri";
import { defineConfig } from "astro/config";
import { addressFor } from "./src/lib/links.ts";
import { SITE } from "./src/site.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The colours come as variables, so that a block of code stands on the ground of the page: site.css. */
export const CODE = {
  themes: { dark: "github-dark-default" },
  defaultColor: false,
} as const;

export default defineConfig({
  site: SITE,
  server: { port: 4321 },
  prefetch: { prefetchAll: true },
  markdown: {
    shikiConfig: CODE,
    processor: satteri({
      mdastPlugins: [
        {
          name: "links-between-pages",
          link(node, page) {
            if (page.fileURL === undefined) return;
            const path = relative(ROOT, fileURLToPath(page.fileURL));
            page.setField(node, "url", addressFor(node.url, path));
          },
        },
      ],
    }),
  },
});
