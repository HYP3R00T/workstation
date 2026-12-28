// Lists in the front matter of a skill or an agent file.

/** A list written as `a, b` or as YAML lines `- a`, as the loose frontmatter reader joins them. */
export function listOf(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const items = value
    .replace(/^\[|\]$/g, "")
    .split(/\s*,\s*|\s+-\s+|^-\s+/)
    .map((item) => item.trim().replace(/^["']|["']$/g, ""))
    .filter((item) => item !== "");
  return items.length === 0 ? undefined : items;
}
