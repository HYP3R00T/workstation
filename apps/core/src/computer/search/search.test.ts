// Search in notes and documents, and by meaning, with a table of a few made-up words in place of the real one.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MeaningSearch, Project } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { SearchIndex } from "../../conversation/messages/search-index.ts";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { Meaning, PIECES, partsOf, piecesOf, TABLE } from "./meaning.ts";
import { MeaningModel } from "./model.ts";
import { Pages, passagesOf } from "./pages.ts";
import { Vectors } from "./vectors.ts";

/** Words with what they are about: storage, food, and neither. */
const WORDS: [string, number[]][] = [
  ["[UNK]", [0, 0, 1]],
  ["cach", [1, 0, 0]],
  ["##ing", [0, 0, 0.1]],
  ["keep", [0.9, 0, 0.1]],
  ["copies", [0.9, 0.1, 0]],
  ["soup", [0, 1, 0]],
  ["recipe", [0, 0.9, 0.1]],
];

const table = (): Buffer => {
  const numbers = new Float32Array(WORDS.flatMap(([, vector]) => vector));
  const head = JSON.stringify({
    embeddings: {
      dtype: "F32",
      shape: [WORDS.length, 3],
      data_offsets: [0, numbers.byteLength],
    },
  });
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(head.length));
  return Buffer.concat([size, Buffer.from(head), Buffer.from(numbers.buffer)]);
};
const pieces = (): Buffer =>
  Buffer.from(
    JSON.stringify({
      model: {
        vocab: Object.fromEntries(WORDS.map(([word], at) => [word, at])),
      },
    }),
  );

let base = "";
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-meaning-"));
  await mkdir(join(base, "table"));
  await writeFile(join(base, "table", TABLE), table());
  await writeFile(join(base, "table", PIECES), pieces());
});
afterAll(() => rm(base, { recursive: true, force: true }));

test("a text is cut into known pieces, and a long one into parts", () => {
  const known = new Map(WORDS.map(([word], at) => [word, at]));
  assert.deepEqual(piecesOf("Cáching, soups soup", known), [1, 2, 5]);
  assert.equal(partsOf("one\n".repeat(10)).length, 1);
  assert.ok(partsOf(`${"word ".repeat(100)}\n`.repeat(5)).length > 2);
});

test("what is about the same is found without a shared word, once the table is there", async () => {
  const lines = [
    { id: 1, role: "user" as const, text: "keep copies", at: 1 },
    { id: 2, role: "user" as const, text: "soup recipe", at: 2 },
  ];
  const found = async (folder: string | undefined, name: string) => {
    const index = new SearchIndex(join(base, name), folder);
    await index.update([{ id: 7, updatedAt: 1 }], async (_, after) =>
      lines.filter((line) => line.id > after),
    );
    const hits = await index.search("caching", undefined);
    const elsewhere = await index.search("caching", new Set([8]));
    const word = await index.search("soup copies", undefined);
    index.forget(7);
    const gone = await index.search("caching", undefined);
    index.close();
    assert.deepEqual([elsewhere, gone], [[], []]);
    assert.deepEqual(word.map(({ snippet }) => snippet).sort(), [
      "keep «copies»",
      "«soup» recipe",
    ]);
    return hits.map((hit) => hit.entryId);
  };
  assert.deepEqual(await found(undefined, "words.sqlite"), []);
  assert.deepEqual(await found(join(base, "none"), "none.sqlite"), []);
  assert.deepEqual(await found(join(base, "table"), "meaning.sqlite"), [1]);
});

test("a document is found by its passage, again after it changed, and not after it is gone", async () => {
  assert.deepEqual(
    passagesOf("# One\ntext\n\n## Two\nmore\n").map(({ line }) => line),
    [1, 4],
  );
  const db = new DatabaseSync(join(base, "pages.sqlite"));
  const pages = new Pages(
    db,
    new Vectors(db, new Meaning(join(base, "table"))),
  );
  const file = join(base, "notes.md");
  const find = async (query: string) =>
    (await pages.search(query, [file], 5)).map(({ line }) => line);
  await writeFile(file, "# Food\nsoup recipe\n\n# Store\nkeep copies\n");
  assert.deepEqual(await find("caching"), [4]);
  // Two at once read the file once.
  await writeFile(file, "# Store\nzebra\n");
  await utimes(file, 5, 5);
  assert.deepEqual(await Promise.all([find("zebra"), find("zebra")]), [
    [1],
    [1],
  ]);
  assert.deepEqual(await find("caching"), []);
  await rm(file);
  assert.deepEqual(await find("zebra"), []);
  assert.deepEqual(await pages.search("zebra", [], 5), []);
  db.close();
});

test("the table comes only as the file it should be, and goes with the switch", async () => {
  const files: Record<string, Buffer> = {
    "/table": table(),
    "/pieces": pieces(),
  };
  const server = createServer((request, response) =>
    response.end(files[request.url ?? ""]),
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const folder = join(base, "got");
  let cleared = 0;
  const meaning = new Meaning(folder);
  const model = new MeaningModel(folder, meaning, () => cleared++, [
    {
      name: PIECES,
      url: `${url}/pieces`,
      bytes: pieces().length,
      hash: {
        git: createHash("sha1")
          .update(`blob ${pieces().length}\0`)
          .update(pieces())
          .digest("hex"),
      },
    },
    {
      name: TABLE,
      url: `${url}/table`,
      bytes: table().length,
      hash: { sha256: createHash("sha256").update(table()).digest("hex") },
    },
  ]);
  const settled = () =>
    until(async () => {
      const state = model.state();
      return state.getting === undefined ? state : undefined;
    });
  try {
    const other = table();
    other[other.length - 1] = 1;
    files["/table"] = other;
    assert.equal(model.state().on, false);
    assert.equal((await model.set(true)).getting, 0);
    assert.match((await settled()).problem ?? "", /not the file it should be/);
    assert.equal(model.state().on, false);
    files["/table"] = table();
    await model.set(true);
    assert.deepEqual(await settled(), { on: true, bytes: model.state().bytes });
    assert.ok((await meaning.of("caching")) !== undefined);
    await model.set(false);
    assert.deepEqual([model.state().on, cleared], [false, 1]);
  } finally {
    server.close();
  }
});

test("an agent finds its own project's notes and documents, and Athena all of them", async () => {
  const s: ScriptedCore = await scriptedCore();
  try {
    const make = async (name: string) => {
      const folder = join(s.base, name);
      await mkdir(join(folder, "texts"), { recursive: true });
      await writeFile(join(folder, "texts/plan.md"), `The zebra of ${name}\n`);
      await writeFile(join(folder, "code.ts"), "// zebra\n");
      return (
        await s.request<Project>("POST", "/api/projects", {
          name,
          folders: [folder],
        })
      ).body;
    };
    const garden = await make("Garden");
    const kitchen = await make("Kitchen");
    await s.request("POST", "/api/notes", {
      scope: garden.id,
      text: "Zebras eat the beds",
    });
    const { sections, coordinator } = await s.workspace();
    const { id } = (
      await s.request<{ id: number }>("POST", "/api/conversations", {
        sectionId: sections.find((item) => item.projectId === garden.id)?.id,
      })
    ).body;
    const own = await s.tool(id, "search_conversations", { query: "zebra" });
    assert.match(own.text, /Garden\/texts\/plan\.md:1: The «zebra» of Garden/);
    assert.match(own.text, /notes\.md:\d+: .*«Zebras» eat the beds/);
    assert.doesNotMatch(own.text, /Kitchen|code\.ts/);
    const all = await s.tool(coordinator, "search_conversations", {
      query: "zebra",
    });
    assert.match(all.text, /Garden\/texts\/plan\.md[\s\S]*Kitchen\/texts/);
    assert.ok(kitchen.id);

    const { body } = await s.request<MeaningSearch>(
      "GET",
      "/api/search/meaning",
    );
    assert.deepEqual(body, { on: false, bytes: 30_920_426 });
  } finally {
    await s.close();
  }
});
