// The text of Word, PowerPoint, Excel and OpenDocument files. Only what a reader needs: paragraphs, headings, tables as
// "a | b", one part for each sheet or slide. Pictures, comments and layout are left out.
import { openZip, type Zip } from "./zip.ts";

type Attributes = Record<string, string>;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return NAMED[name] ?? whole;
    const code = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Goes through a document's tags and texts in order. */
function walk(
  xml: string,
  on: {
    open: (tag: string, attributes: Attributes) => void;
    close: (tag: string) => void;
    text: (text: string) => void;
  },
): void {
  for (const [, shut, tag, rest, empty, text] of xml.matchAll(
    /<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g,
  )) {
    if (text !== undefined) on.text(decode(text));
    else if (tag === undefined) continue;
    else if (shut === "/") on.close(tag);
    else {
      on.open(
        tag,
        Object.fromEntries(
          [
            ...(rest ?? "").matchAll(
              /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
            ),
          ].map(([, name, one, two]) => [name, decode(one ?? two ?? "")]),
        ),
      );
      if (empty === "/") on.close(tag);
    }
  }
}

/** Lines written piece by piece; inside a table a cell's paragraphs stay on the row's line. */
class Lines {
  #done: string[] = [];
  #line = "";
  #cells: string[][] = [];

  add(text: string): void {
    this.#line += text;
  }

  end(mark = ""): void {
    if (this.#cells.length > 0) {
      this.#line += " ";
      return;
    }
    this.#done.push(
      this.#line.trim() === "" ? "" : `${mark}${this.#line.trimEnd()}`,
    );
    this.#line = "";
  }

  row(): void {
    this.#cells.push([]);
  }

  cell(): void {
    this.#cells.at(-1)?.push(this.#line.replace(/\s+/g, " ").trim());
    this.#line = "";
  }

  rowEnd(): void {
    const cells = this.#cells.pop() ?? [];
    while (cells.at(-1) === "") cells.pop();
    // A table in a table reads as part of the cell around it.
    if (this.#cells.length > 0) this.#line += `${cells.join(" | ")} `;
    else this.#done.push(cells.join(" | "));
  }

  toString(): string {
    this.end();
    return this.#done
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
}

const part = (zip: Zip, name: string): string => {
  const text = zip.text(name);
  if (text === undefined)
    throw new Error("The file is damaged or not what its name says.");
  return text;
};

function word(zip: Zip): string {
  const lines = new Lines();
  let reading = false;
  // A paragraph's settings list tab stops by the same name as a tab.
  let inRun = false;
  let mark = "";
  walk(part(zip, "word/document.xml"), {
    open: (tag, attributes) => {
      if (tag === "w:t") reading = true;
      else if (tag === "w:r") inRun = true;
      else if (tag === "w:tab" && inRun) lines.add("\t");
      else if (tag === "w:br") lines.add("\n");
      else if (tag === "w:p") mark = "";
      else if (tag === "w:pStyle") {
        const level = /^heading ?(\d)$/i.exec(attributes["w:val"] ?? "")?.[1];
        if (level !== undefined) mark = `${"#".repeat(Number(level))} `;
      } else if (tag === "w:numPr") mark ||= "- ";
      else if (tag === "w:tr") lines.row();
    },
    close: (tag) => {
      if (tag === "w:t") reading = false;
      else if (tag === "w:r") inRun = false;
      else if (tag === "w:p") lines.end(mark);
      else if (tag === "w:tc") lines.cell();
      else if (tag === "w:tr") lines.rowEnd();
    },
    text: (text) => {
      if (reading) lines.add(text);
    },
  });
  return lines.toString();
}

/** The parts of a presentation in order: `ppt/slides/slide2.xml` before `slide10.xml`. */
function slides(zip: Zip): string {
  return zip.names
    .flatMap((name) => {
      const n = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1];
      return n === undefined ? [] : [{ name, n: Number(n) }];
    })
    .toSorted((a, b) => a.n - b.n)
    .map(({ name, n }) => {
      const lines = new Lines();
      let reading = false;
      walk(part(zip, name), {
        open: (tag) => {
          if (tag === "a:t") reading = true;
          else if (tag === "a:br") lines.add("\n");
          else if (tag === "a:tr") lines.row();
        },
        close: (tag) => {
          if (tag === "a:t") reading = false;
          else if (tag === "a:p") lines.end();
          else if (tag === "a:tc") lines.cell();
          else if (tag === "a:tr") lines.rowEnd();
        },
        text: (text) => {
          if (reading) lines.add(text);
        },
      });
      return `# Slide ${n}\n\n${lines}`;
    })
    .join("\n\n");
}

/** Excel keeps a date as days since 1900 and only its style says so: the numbers of the styles that are dates. */
function dateStyles(zip: Zip): Set<number> {
  const custom = new Map<string, string>();
  const dates = new Set<number>();
  let inCells = false;
  let n = 0;
  walk(zip.text("xl/styles.xml") ?? "", {
    open: (tag, attributes) => {
      if (tag === "numFmt")
        custom.set(attributes.numFmtId ?? "", attributes.formatCode ?? "");
      else if (tag === "cellXfs") inCells = true;
      else if (tag === "xf" && inCells) {
        const id = Number(attributes.numFmtId ?? 0);
        const code = (custom.get(String(id)) ?? "").replace(
          /"[^"]*"|\[[^\]]*\]|\\./g,
          "",
        );
        if ((id >= 14 && id <= 22) || /[dy]|h.*m|m.*s/i.test(code))
          dates.add(n);
        n += 1;
      }
    },
    close: (tag) => {
      if (tag === "cellXfs") inCells = false;
    },
    text: () => {},
  });
  return dates;
}

function dateOf(days: number): string {
  const iso = new Date(Math.round((days - 25_569) * 86_400) * 1000)
    .toISOString()
    .slice(0, 19);
  const [day, time] = iso.split("T") as [string, string];
  if (days < 1) return time;
  return time === "00:00:00" ? day : `${day} ${time}`;
}

/** A cell's column from its name, counted from 0: "A" is 0, "AB" is 27. */
const columnOf = (name: string): number =>
  [...name.replace(/\d+$/, "")].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

function workbook(zip: Zip): string {
  const shared: string[] = [];
  let reading = false;
  let said = "";
  walk(zip.text("xl/sharedStrings.xml") ?? "", {
    open: (tag) => {
      if (tag === "si") said = "";
      reading = tag === "t";
    },
    close: (tag) => {
      if (tag === "si") shared.push(said);
      reading = false;
    },
    text: (text) => {
      if (reading) said += text;
    },
  });
  const targets = new Map<string, string>();
  walk(part(zip, "xl/_rels/workbook.xml.rels"), {
    open: (_, { Id, Target }) => {
      if (Id !== undefined && Target !== undefined)
        targets.set(
          Id,
          Target.startsWith("/") ? Target.slice(1) : `xl/${Target}`,
        );
    },
    close: () => {},
    text: () => {},
  });
  const dates = dateStyles(zip);
  const sheets: string[] = [];
  walk(part(zip, "xl/workbook.xml"), {
    open: (tag, attributes) => {
      if (tag !== "sheet") return;
      const file = targets.get(attributes["r:id"] ?? "");
      const xml = file === undefined ? undefined : zip.text(file);
      if (xml !== undefined)
        sheets.push(`# ${attributes.name}\n\n${sheet(xml, shared, dates)}`);
    },
    close: () => {},
    text: () => {},
  });
  return sheets.join("\n\n");
}

function sheet(
  xml: string,
  shared: readonly string[],
  dates: ReadonlySet<number>,
): string {
  const rows: string[] = [];
  let cells: string[] = [];
  let cell: Attributes = {};
  let value = "";
  let reading = false;
  walk(xml, {
    open: (tag, attributes) => {
      if (tag === "row") cells = [];
      else if (tag === "c") {
        cell = attributes;
        value = "";
      }
      reading = tag === "v" || tag === "t";
    },
    close: (tag) => {
      reading = false;
      if (tag === "row") rows.push(cells.join(" | "));
      else if (tag === "c" && value !== "") {
        const column = columnOf(cell.r ?? "");
        // Empty cells keep their place, so columns line up.
        while (column < 16_384 && cells.length < column) cells.push("");
        cells.push(
          (cell.t === "s"
            ? (shared[Number(value)] ?? "")
            : cell.t === "b"
              ? value === "1"
                ? "TRUE"
                : "FALSE"
              : (cell.t ?? "n") === "n" && dates.has(Number(cell.s))
                ? dateOf(Number(value))
                : value
          ).replace(/\s*\n\s*/g, " "),
        );
      }
    },
    text: (text) => {
      if (reading) value += text;
    },
  });
  return rows.join("\n").trimEnd();
}

function openDocument(zip: Zip): string {
  const lines = new Lines();
  let depth = 0;
  let slide = 0;
  let mark = "";
  walk(part(zip, "content.xml"), {
    open: (tag, attributes) => {
      if (tag === "text:p" || tag === "text:h") depth += 1;
      else if (tag === "text:list-item") mark = "- ";
      else if (tag === "text:tab") lines.add("\t");
      else if (tag === "text:s") lines.add(" ");
      else if (tag === "text:line-break") lines.add("\n");
      else if (tag === "table:table-row") lines.row();
      else if (
        tag === "table:table" &&
        attributes["table:name"] !== undefined
      ) {
        lines.add(`# ${attributes["table:name"]}`);
        lines.end();
      } else if (tag === "draw:page") {
        slide += 1;
        lines.end();
        lines.add(`# Slide ${slide}`);
        lines.end();
      }
    },
    close: (tag) => {
      if (tag === "text:p" || tag === "text:h") {
        depth -= 1;
        lines.end(tag === "text:h" ? "## " : mark);
        mark = "";
      } else if (tag === "table:table-cell") lines.cell();
      else if (tag === "table:table-row") lines.rowEnd();
    },
    text: (text) => {
      if (depth > 0) lines.add(text);
    },
  });
  return lines.toString();
}

const READERS: Record<string, (zip: Zip) => string> = {
  docx: word,
  pptx: slides,
  xlsx: workbook,
  odt: openDocument,
  ods: openDocument,
  odp: openDocument,
};

export const OFFICE = Object.keys(READERS);

export function officeText(kind: string, bytes: Uint8Array): string {
  const reader = READERS[kind];
  if (reader === undefined) throw new Error(`No reader for .${kind} files.`);
  return reader(openZip(bytes));
}
