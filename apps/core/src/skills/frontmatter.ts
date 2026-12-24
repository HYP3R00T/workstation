// The YAML frontmatter of a `SKILL.md`, read for its top-level scalar fields only: `name`, `description` and
// `disable-model-invocation`. Handles plain, quoted, folded (`>`) and literal (`|`) values and plain values that run on
// over indented lines, and one level of nested fields. Enough for the Agent Skills format, with no
// dependency.

type Frontmatter = {
  fields: Record<string, string>;
  /** Fields that hold fields of their own, one level deep, such as a tool's `input`. */
  maps: Record<string, Record<string, string>>;
  /** The text after the frontmatter. */
  body: string;
};

/** Splits a `SKILL.md` into its frontmatter fields and body; `undefined` when it has no frontmatter. */
export function parseFrontmatter(text: string): Frontmatter | undefined {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return undefined;
  const end = lines.findIndex(
    (line, index) => index > 0 && /^---\s*$/.test(line),
  );
  if (end < 0) return undefined;
  const fields: Record<string, string> = {};
  const maps: Frontmatter["maps"] = {};
  let index = 1;
  while (index < end) {
    const line = lines[index] ?? "";
    const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line);
    index++;
    if (match === null) continue;
    const key = match[1] ?? "";
    const raw = (match[2] ?? "").trim();
    // The indented lines that belong to this key.
    const block: string[] = [];
    while (index < end && /^(\s+\S|\s*$)/.test(lines[index] ?? "")) {
      block.push(lines[index] ?? "");
      index++;
    }
    if (/^[>|][+-]?$/.test(raw)) {
      const indent = Math.min(
        ...block
          .filter((item) => item.trim() !== "")
          .map((item) => /^\s*/.exec(item)?.[0].length ?? 0),
      );
      const content = block.map((item) => item.slice(indent).trimEnd());
      fields[key] = (
        raw.startsWith(">") ? fold(content) : content.join("\n")
      ).trim();
    } else if (raw === "" && block.some((item) => /^\s+\S+:/.test(item))) {
      maps[key] = Object.fromEntries(
        block.flatMap((item) => {
          const [, name, value] =
            /^\s+([A-Za-z0-9_-]+\??):\s*(.*)$/.exec(item) ?? [];
          return name === undefined
            ? []
            : [[name, unquote((value ?? "").trim())]];
        }),
      );
    } else {
      const joined = [raw, ...block.map((item) => item.trim())]
        .filter((item) => item !== "")
        .join(" ");
      fields[key] = unquote(joined);
    }
  }
  return { fields, maps, body: lines.slice(end + 1).join("\n") };
}

/** Folded style: lines join with spaces, a blank line is a line break. */
function fold(lines: readonly string[]): string {
  const out: string[] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line === "") {
      out.push(current.join(" "));
      current = [];
    } else current.push(line);
  }
  out.push(current.join(" "));
  return out.join("\n");
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"'))
    return value
      .slice(1, -1)
      .replace(/\\(["\\n])/g, (_, char: string) =>
        char === "n" ? "\n" : char,
      );
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'"))
    return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

/** A frontmatter boolean: `true`, `yes` or `on`. */
export function truthy(value: string | undefined): boolean {
  return value !== undefined && /^(true|yes|on)$/i.test(value.trim());
}
