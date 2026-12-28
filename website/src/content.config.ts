// The website's collections: `docs`, a Markdown file for each page.

import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { GROUPS } from "./lib/groups.ts";

const docs = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/docs" }),
  schema: z.object({
    title: z.string(),
    /** One sentence: under the title, in the overview and in the search. */
    description: z.string(),
    group: z.enum(GROUPS),
    /** Its place in the group. */
    order: z.number(),
  }),
});

export const collections = { docs };
