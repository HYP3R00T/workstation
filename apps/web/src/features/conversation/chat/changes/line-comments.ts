// Comments on lines of a change, and the message they become. The owner reads and sends it from the message box.

/** A line of a difference, as git writes it, with its number in the file: of a removed line, in the old one. */
export type DiffLine = { text: string; line?: number };

export type LineComment = {
  path: string;
  /** Its place in the difference. */
  at: number;
  /** As git writes it: with a space, + or - before it. */
  code: string;
  line: number;
  text: string;
};

export function numbered(diff: string): DiffLine[] {
  let before = 0;
  let after = 0;
  return diff
    .replace(/\n$/, "")
    .split("\n")
    .map((text) => {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
      if (hunk !== null) {
        before = Number(hunk[1]);
        after = Number(hunk[2]);
        return { text };
      }
      if (text.startsWith("\\")) return { text };
      if (text.startsWith("-")) return { text, line: before++ };
      if (!text.startsWith("+")) before++;
      return { text, line: after++ };
    });
}

/** The code in marks that its own cannot end. */
function quoted(code: string): string {
  const longest = Math.max(
    0,
    ...(code.match(/`+/g) ?? []).map((run) => run.length),
  );
  const marks = "`".repeat(longest + 1);
  const pad = longest > 0 ? " " : "";
  return `${marks}${pad}${code}${pad}${marks}`;
}

export function commentsMessage(
  about: string,
  comments: readonly LineComment[],
): string {
  const parts = [...comments]
    .sort((a, b) => a.path.localeCompare(b.path) || a.at - b.at)
    .map(({ path, line, code, text }) => {
      const what = code.slice(1).trim().slice(0, 200);
      const where = `${quoted(path)}, ${code.startsWith("-") ? "removed line" : "line"} ${line}`;
      return `${where}${what === "" ? "" : `: ${quoted(what)}`}\n${text}`;
    });
  return [about, ...parts].join("\n\n");
}
