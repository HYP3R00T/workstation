// All pages of the documentation with a line on each, for agents: https://llmstxt.org.

import type { APIRoute } from "astro";
import { docsGroups } from "../lib/docs.ts";
import { markdownAddress } from "../lib/markdown.ts";
import { SITE } from "../site.ts";

export const GET: APIRoute = async ({ site = SITE }) => {
  const groups = await docsGroups();
  const parts = groups.map(({ name, about, pages }) =>
    [
      `## ${name}\n\n${about}\n`,
      ...pages.map(
        ({ id, data }) =>
          `- [${data.title}](${new URL(markdownAddress(id), site)}): ${data.description}`,
      ),
    ].join("\n"),
  );
  return new Response(
    `# Workstation\n\n> A free, open source place where AI agents work on your own Linux computer.\n\n${parts.join("\n\n")}\n`,
    { headers: { "content-type": "text/plain; charset=utf-8" } },
  );
};
