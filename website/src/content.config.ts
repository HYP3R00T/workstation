// The website's collections: `docs`, the pages in the repository's folder docs/.

import { defineCollection } from "astro:content";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { HIDDEN, isShown } from "./lib/groups.ts";

const DOCS = new URL("../../docs/", import.meta.url);

// A folder that nobody gave a place would be missing without a word.
for (const page of globSync("**/*.md", { cwd: fileURLToPath(DOCS) }))
  isShown(page);

const docs = defineCollection({
  loader: glob({
    pattern: ["*/**/*.md", ...HIDDEN.map((folder) => `!${folder}/**`)],
    base: DOCS,
    generateId: ({ entry }) => entry.replace(/\.md$/, ""),
  }),
  schema: z.object({
    title: z.string(),
    /** One sentence: under the title, in the overview and in the search. */
    description: z.string(),
    /** Its place in its folder. */
    order: z.number(),
  }),
});

export const collections = { docs };
