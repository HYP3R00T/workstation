// Finding the maths in an answer. Models write it as \( … \), \[ … \], $ … $ or $$ … $$, and prices and shell
// variables have dollars too, so only what is surely maths is handed on, always in double dollars.

/** Code, which is left as it is: fences first, then spans. */
const CODE =
  /(^ *(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ *\2[^\n]*$|(?![\s\S]))|(`+)[^`][\s\S]*?\3)/gm;

/** A display formula stands on lines of its own, as deep as the line it began on. */
const block = (lead: string, formula: string) =>
  `${lead}$$\n${formula
    .trim()
    .split("\n")
    .map((line) => lead + line.trim())
    .join("\n")}\n${lead}$$`;

const inline = (_: string, formula: string) => `$$${formula.trim()}$$`;

const marked = (text: string) =>
  text
    .replace(
      /^([ \t]*)(?:\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$)[ \t]*$/gm,
      (_, lead: string, a?: string, b?: string) => block(lead, a ?? b ?? ""),
    )
    .replace(/\\\[([^\n]+?)\\\]/g, inline)
    .replace(/\\\(([\s\S]+?)\\\)/g, inline)
    // One dollar each side, tight against the formula, and nothing like "$5 or $10" or "$HOME/$USER".
    .replace(
      /(?<![\\$\w])\$(?![\s$])((?:[^$\n\\]|\\.)+?)(?<!\s)\$(?![\w$])/g,
      (whole, formula: string) =>
        /^\d[\d.,]*$/.test(formula) ? whole : `$$${formula}$$`,
    );

/** The text with its maths in double dollars, or undefined when it has none. */
export function withMaths(text: string): string | undefined {
  if (!/\\\(|\\\[|\$/.test(text)) return undefined;
  let out = "";
  let from = 0;
  let any = false;
  const add = (part: string) => {
    const done = marked(part);
    any ||= done.includes("$$");
    out += done;
  };
  for (const code of text.matchAll(CODE)) {
    add(text.slice(from, code.index));
    out += code[0];
    from = code.index + code[0].length;
  }
  add(text.slice(from));
  return any ? out : undefined;
}
