// A web page as text an agent can read: scripts, styles and markup gone, links kept as "text (url)", headings and list
// items on lines of their own, entities decoded, blank runs collapsed.

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, name: string) => {
      if (name.startsWith("#x") || name.startsWith("#X"))
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      if (name.startsWith("#"))
        return String.fromCodePoint(Number(name.slice(1)));
      return ENTITIES[name.toLowerCase()] ?? whole;
    },
  );
}

/** The page's title, if it has one. */
export function titleOf(html: string): string | undefined {
  const found = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title =
    found === undefined
      ? ""
      : decodeEntities(found).replace(/\s+/g, " ").trim();
  return title === "" ? undefined : title;
}

export function pageText(html: string, base?: string): string {
  let text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi,
      "",
    )
    .replace(
      /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href: string, inner: string) => {
        const label = inner.replace(/<[^>]+>/g, "").trim();
        if (label === "") return "";
        if (href.startsWith("#") || href.startsWith("javascript:"))
          return label;
        let url = href;
        try {
          url = base === undefined ? href : new URL(href, base).toString();
        } catch {
          // Keep it as written.
        }
        return `${label} (${url})`;
      },
    )
    .replace(
      /<(h[1-6])\b[^>]*>/gi,
      (_, tag: string) => `\n\n${"#".repeat(Number(tag[1]))} `,
    )
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(
      /<\/(p|div|section|article|header|footer|h[1-6]|ul|ol|table|tr|pre|blockquote|main|nav)>/gi,
      "\n",
    )
    .replace(/<(td|th)\b[^>]*>/gi, " | ")
    .replace(/<\/?(button|label|option|select|input|textarea)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "");
  text = decodeEntities(text)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return text.trim();
}
