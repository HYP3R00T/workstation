// Drawing a Mermaid diagram as an SVG picture. Only ever loaded on demand, so a page without diagrams never needs it.
import mermaid from "mermaid";

export async function draw(
  text: string,
  dark: boolean,
): Promise<{ url: string; width: number }> {
  mermaid.initialize({
    theme: dark ? "dark" : "neutral",
    securityLevel: "strict",
  });
  const { svg } = await mermaid.render("diagram", text);
  const width = /viewBox="\S+ \S+ (\S+) /.exec(svg)?.[1];
  return {
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: Number(width) || 600,
  };
}
