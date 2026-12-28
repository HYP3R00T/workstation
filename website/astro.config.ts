import { defineConfig } from "astro/config";

/** The colours come as variables, so that a block of code stands on the ground of the page: site.css. */
export const CODE = {
  themes: { dark: "github-dark-default" },
  defaultColor: false,
} as const;

export default defineConfig({
  site: "https://workstation.hyperoot.dev",
  server: { port: 4321 },
  prefetch: { prefetchAll: true },
  markdown: { shikiConfig: CODE },
});
