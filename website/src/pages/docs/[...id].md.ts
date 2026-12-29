// Each page of the documentation as Markdown, at its own address with .md at the end.

import type { APIRoute } from "astro";
import { type DocsPage, docsPages } from "../../lib/docs.ts";
import { pageMarkdown } from "../../lib/markdown.ts";
import { SITE } from "../../site.ts";

export const getStaticPaths = async () =>
  (await docsPages()).map((page) => ({
    params: { id: page.id },
    props: { page },
  }));

export const GET: APIRoute<{ page: DocsPage }> = ({ props, site = SITE }) =>
  new Response(pageMarkdown(props.page, site), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
