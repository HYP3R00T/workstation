// Documents as text: small Word, Excel, PowerPoint and OpenDocument files and a PDF made here, and what is said of a
// file that cannot be read.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { documentKind, documentText } from "./document.ts";

/** A zip archive with its files stored as they are. */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

const cell = (text: string) =>
  `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
const DOCX = zip({
  "word/document.xml": `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>Plan &amp; cost</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">First </w:t></w:r><w:r><w:t>line</w:t></w:r></w:p>
    <w:tbl><w:tr>${cell("Ada")}${cell("42")}</w:tr></w:tbl></w:body></w:document>`,
});
const XLSX = zip({
  "xl/workbook.xml": `<workbook><sheets><sheet name="Costs" r:id="r1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst><si><t>When</t></si><si><r><t>Total </t></r><r><t>sum</t></r></si></sst>`,
  "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row><c r="A2" s="1"><v>46378</v></c><c r="C2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>`,
});

const PDF = (() => {
  const drawn = "BT /F1 12 Tf 20 100 Td (Hello from a PDF) Tj ET";
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${drawn.length}>>stream\n${drawn}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let body = "%PDF-1.4\n";
  const starts = objects.map((object, index) => {
    const start = body.length;
    body += `${index + 1} 0 obj${object}endobj\n`;
    return start;
  });
  const table = starts
    .map((start) => `${String(start).padStart(10, "0")} 00000 n \n`)
    .join("");
  return Buffer.from(
    `${body}xref\n0 6\n0000000000 65535 f \n${table}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF`,
  );
})();

test("Word, Excel, PowerPoint, OpenDocument and PDF files become text", async () => {
  assert.equal(
    await documentText("docx", DOCX),
    "# Plan & cost\nFirst line\nAda | 42",
  );
  assert.equal(
    await documentText("xlsx", XLSX),
    "# Costs\n\nWhen |  | Total sum\n2026-12-22 |  | 2",
  );
  const slide = (text: string) =>
    `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
  assert.equal(
    await documentText(
      "pptx",
      zip({
        "ppt/slides/slide10.xml": slide("Last"),
        "ppt/slides/slide2.xml": slide("First"),
      }),
    ),
    "# Slide 2\n\nFirst\n\n# Slide 10\n\nLast",
  );
  assert.equal(
    await documentText(
      "odt",
      zip({
        "content.xml": `<office:text><text:h>Title</text:h><text:p>One <text:span>two</text:span></text:p></office:text>`,
      }),
    ),
    "## Title\nOne two",
  );
  assert.equal(await documentText("pdf", PDF), "# Page 1\n\nHello from a PDF");
});

test("a damaged file is an error in words, and only documents are taken for one", async () => {
  await assert.rejects(documentText("docx", Buffer.from("no")), /damaged/);
  await assert.rejects(documentText("pdf", Buffer.from("no")), /PDF/i);
  assert.equal(documentKind("a/Report.PDF"), "pdf");
  assert.equal(documentKind("x", "application/pdf; q=1"), "pdf");
  assert.equal(documentKind("notes.md"), undefined);
});

test("read opens a document as text, in parts, and attached files are kept for it", async () => {
  const s = await scriptedCore();
  try {
    const { body } = await s.request<{ id: number; folder: string }>(
      "POST",
      "/api/conversations",
      {},
    );
    const path = join(s.base, "costs.xlsx");
    await writeFile(path, XLSX);
    const whole = await s.tool(body.id, "read", { path });
    assert.match(whole.text, /2026-12-22 \| {2}\| 2/);
    const part = await s.tool(body.id, "read", { path, offset: 3, limit: 1 });
    assert.match(part.text, /^When \| {2}\| Total sum\nShowing lines 3-3 of 4/);
  } finally {
    await s.close();
  }
});
