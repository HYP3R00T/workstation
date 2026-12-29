// The readers of other programs' conversations, on made-up files in the form each program writes.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import type { OtherProgram } from "@workstation/protocol/settings";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { OtherPrograms, readersFor } from "./library.ts";
import { Marks, placeIn } from "./marks.ts";
import type { Said } from "./reader.ts";

const home = mkdtempSync(join(tmpdir(), "ws-others-"));
const imports = join(home, "imports");
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The nth minute of a made-up day. */
const at = (minute: number) =>
  new Date(Date.UTC(2026, 0, 5, 9, minute)).toISOString();
const put = (path: string, content: string | Uint8Array) => {
  mkdirSync(dirname(join(home, path)), { recursive: true });
  writeFileSync(join(home, path), content);
};
const jsonl = (...rows: object[]) =>
  `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;

const codexHead = (id: number, more: object = {}) => ({
  timestamp: at(0),
  type: "session_meta",
  payload: {
    ...{ id: uuid(id), timestamp: at(0), cwd: "/work/shop" },
    ...{ originator: "codex-tui", source: "cli", thread_source: "user" },
    ...more,
  },
});
const codexSaid = (minute: number, type: string, text: string, more = {}) => ({
  timestamp: at(minute),
  type: "event_msg",
  payload: {
    type: "item_completed",
    item: { type, content: [{ type: "text", text }], ...more },
  },
});
const claudeLine = (
  minute: number,
  type: string,
  content: unknown,
  more = {},
) => ({
  ...{ type, isSidechain: false, timestamp: at(minute), cwd: "/work/blog" },
  ...{ entrypoint: "cli", message: { role: type, content } },
  ...more,
});

let library: OtherPrograms;
beforeAll(() => {
  const day = ".codex/sessions/2026/01/05/rollout-2026-01-05T09-00-00-";
  put(
    `${day}${uuid(1)}.jsonl.zst`,
    zstdCompressSync(
      jsonl(
        codexHead(1),
        {
          type: "response_item",
          payload: {
            ...{ type: "message", role: "user" },
            content: [{ type: "input_text", text: "# AGENTS.md of the shop" }],
          },
        },
        codexSaid(1, "UserMessage", "Use pnpm in the shop, never npm."),
        codexSaid(2, "CommandExecution", "UserMessage in a tool's output"),
        codexSaid(3, "AgentMessage", "Looking.", { phase: "commentary" }),
        codexSaid(4, "AgentMessage", "Done with pnpm.", {
          phase: "final_answer",
        }),
        codexSaid(
          9,
          "UserMessage",
          "# Files mentioned by the user:\n\n## a.png: /tmp/a.png\n\n## My request for Codex:\nMake the header smaller.",
        ),
      ),
    ),
  );
  // A helper's, a review's and a script's thread, and one that is cut off.
  put(
    `${day}${uuid(2)}.jsonl`,
    jsonl(
      codexHead(2, { source: { subagent: { other: "x" } } }),
      codexSaid(1, "UserMessage", "from an agent"),
    ),
  );
  put(
    `${day}${uuid(3)}.jsonl`,
    jsonl(
      codexHead(3, { source: "exec", originator: "codex_exec" }),
      codexSaid(1, "UserMessage", "from a script"),
    ),
  );
  put(`${day}${uuid(4)}.jsonl.zst`, "no archive");
  put(".codex/auth.json", '{"token":"made-up-token"}');

  put(
    `.claude/projects/-work-blog/${uuid(11)}.jsonl`,
    jsonl(
      { type: "mode", mode: "normal" },
      claudeLine(
        5,
        "user",
        "Short posts, please. <system-reminder>x</system-reminder>",
      ),
      claudeLine(6, "assistant", [
        { type: "thinking", thinking: "hm" },
        { type: "text", text: "Shorter now." },
      ]),
      claudeLine(6, "user", [
        { type: "tool_result", content: "secret output" },
      ]),
      claudeLine(7, "user", "Skill text", { isMeta: true }),
      claudeLine(7, "user", "A summary", { isCompactSummary: true }),
      claudeLine(7, "user", "Another session says hi", {
        origin: { kind: "peer" },
      }),
      claudeLine(7, "user", "A helper asks", { isSidechain: true }),
      claudeLine(
        8,
        "user",
        '<wake reason="mention"><message trigger="true" from="x">Don&#39;t use &lt;br&gt;.</message></wake>',
        {
          origin: { kind: "human" },
        },
      ),
      claudeLine(8, "user", "wrapped", {
        isMeta: true,
        origin: { kind: "task-notification" },
        hearthRelayRows: [
          {
            author_kind: "owner",
            text: "Publish on Mondays.",
            written_at: at(8),
          },
          { author_kind: "agent", text: "I will.", written_at: at(8) },
        ],
      }),
      "{ broken" as unknown as object,
    ),
  );
  // One that Workstation started, or a script.
  put(
    `.claude/projects/-work-blog/${uuid(12)}.jsonl`,
    jsonl(claudeLine(5, "user", "from Workstation", { entrypoint: "sdk-cli" })),
  );
  symlinkSync(
    join(home, ".codex/auth.json"),
    join(home, `.claude/projects/-work-blog/${uuid(13)}.jsonl`),
  );

  put(
    `.pi/agent/sessions/--work-notes--/2026-01-05_${uuid(21)}.jsonl`,
    jsonl(
      { type: "session", id: uuid(21), timestamp: at(0), cwd: "/work/notes" },
      {
        ...{ type: "message", timestamp: at(12) },
        message: {
          role: "user",
          content: [{ type: "text", text: "Tidy my notes." }],
        },
      },
    ),
  );

  mkdirSync(join(home, ".gemini/antigravity"), { recursive: true });
  const table = new DatabaseSync(
    join(home, ".gemini/antigravity/conversation_summaries.db"),
  );
  table.exec(`CREATE TABLE conversation_summaries (conversation_id, title, workspace_uris, last_modified_time, parent_conversation_id);
    CREATE VIRTUAL TABLE conversations_fts USING fts5 (conversation_id, chunk_index, last_modified_time, user_body, user_step_byte_offsets, agent_body, agent_step_byte_offsets);
    INSERT INTO conversation_summaries VALUES ('g1', 'Map', '["file:///work/map"]', '2026-01-05 15:00:00.123456789+05:30', '');`);
  table
    .prepare("INSERT INTO conversations_fts VALUES ('g1', 0, 0, ?, ?, ?, ?)")
    .run("Größer!Blau.", "[[0,0],[5,9]]", "Done.", "[[2,0]]");
  table.close();

  put(
    "imports/copy/conversations.json",
    JSON.stringify([
      {
        ...{ uuid: "c1", name: "Trip", created_at: at(20), updated_at: at(21) },
        chat_messages: [
          { sender: "human", text: "Trains over planes.", created_at: at(20) },
          { sender: "assistant", text: "Good.", created_at: at(21) },
        ],
      },
      {
        ...{ id: "o1", title: "Soup", create_time: Date.parse(at(30)) / 1000 },
        update_time: Date.parse(at(31)) / 1000,
        mapping: {
          b: {
            message: {
              author: { role: "assistant" },
              create_time: Date.parse(at(31)) / 1000,
              content: { parts: ["Boil it."] },
            },
          },
          a: {
            message: {
              author: { role: "user" },
              create_time: Date.parse(at(30)) / 1000,
              content: { parts: ["No onions, ever."] },
            },
          },
          root: {},
        },
      },
    ]),
  );
  library = new OtherPrograms(readersFor(imports, home, {}));
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

const ALL: OtherProgram[] = [
  "codex",
  "claude-code",
  "pi",
  "antigravity",
  "claude",
  "chatgpt",
];
const said = async (program: OtherProgram, id: string) =>
  ((await library.read(program, id, { size: 10_000 }))?.said ?? []).map(
    ({ who, text }) => `${who}: ${text}`,
  );

test("each program's words come out alone, without what it added or its tools printed", async () => {
  assert.deepEqual(await library.there(), ALL);
  assert.deepEqual(await said("codex", uuid(1)), [
    "owner: Use pnpm in the shop, never npm.",
    "agent: Done with pnpm.",
    "owner: Make the header smaller.",
  ]);
  assert.deepEqual(await said("claude-code", uuid(11)), [
    "owner: Short posts, please.",
    "agent: Shorter now.",
    "owner: Don't use <br>.",
    "owner: Publish on Mondays.",
  ]);
  assert.deepEqual(await said("pi", uuid(21)), ["owner: Tidy my notes."]);
  assert.deepEqual(await said("antigravity", "g1"), [
    "owner: Größer!",
    "agent: Done.",
    "owner: Blau.",
  ]);
  assert.deepEqual(await said("claude", "c1"), [
    "owner: Trains over planes.",
    "agent: Good.",
  ]);
  assert.deepEqual(await said("chatgpt", "o1"), [
    "owner: No onions, ever.",
    "agent: Boil it.",
  ]);
});

test("only what the owner began is listed, and a link leads nowhere", async () => {
  const { talks, more } = await library.list({ programs: ALL }, 50);
  assert.equal(more, false);
  assert.deepEqual(
    talks.map(({ talk }) => talk.id).sort(),
    [uuid(1), uuid(11), uuid(21), "c1", "g1", "o1"].sort(),
  );
  const shop = await library.list({ programs: ALL, folder: "Shop" }, 50);
  assert.deepEqual(
    shop.talks.map(({ talk, first }) => [talk.folder, first.text]),
    [["/work/shop", "Use pnpm in the shop, never npm."]],
  );
  assert.equal((await library.list({ programs: ALL }, 2)).more, true);
});

test("a search finds the owner's words, and answers when asked", async () => {
  const find = async (words: string, all = false) =>
    (await library.search(words, { programs: ALL }, { most: 9, all })).hits.map(
      ({ text }) => text,
    );
  assert.deepEqual(await find("PNPM shop"), [
    "Use pnpm in the shop, never npm.",
  ]);
  assert.equal((await find("pnpm", true)).length, 2);
  assert.deepEqual(await find("output"), []);
});

test("a conversation is read in parts, from a place on", async () => {
  const first = await library.read("codex", uuid(1), { size: 10 });
  assert.equal(first?.said.length, 1);
  const rest = await library.read("codex", uuid(1), {
    from: first?.next,
    size: 1000,
  });
  assert.equal(rest?.said[0]?.text, "Done with pnpm.");
  assert.equal(rest?.next, undefined);
  assert.equal(await library.read("codex", "../auth", { size: 9 }), undefined);
});

test("a reader gets what is new across programs, oldest first, and again until it says done", async () => {
  const path = join(home, "marks.json");
  const measure = ({ text }: Said) => text.length;
  const programs = ALL.filter((id) => id !== "antigravity");
  const from = Date.parse(at(0));
  let marks = new Marks(path, silentLogger);
  const next = async (size: number, of: readonly OtherProgram[] = programs) =>
    library.after(marks.of("mira", of, from).marks, { size, measure });
  const heard: string[] = [];
  for (let round = 0; ; round += 1) {
    assert.ok(round < 20);
    const { said, upTo } = await next(30);
    if (upTo === undefined) break;
    const piece = await marks.give("mira", programs, { from, upTo });
    // Cut off here, also over a restart, it gets the same again.
    marks = new Marks(path, silentLogger);
    assert.deepEqual((await next(30)).said, said);
    assert.equal(await marks.done("mira", "other"), false);
    assert.equal(await marks.done("mira", piece), true);
    heard.push(...said.map(({ text }) => text));
  }
  assert.deepEqual(heard, [
    "Use pnpm in the shop, never npm.",
    "Short posts, please.",
    "Don't use <br>.",
    "Publish on Mondays.",
    "Make the header smaller.",
    "Tidy my notes.",
    "Trains over planes.",
    "No onions, ever.",
  ]);
  // A program that is opened later starts where the reader began.
  assert.equal((await next(1000, ALL)).said.length, 2);
  // Another reader has a place of its own, and can begin late.
  const late = marks.of("tom", programs, Date.parse(at(15))).marks;
  const { said, more } = await library.after(late, { size: 1000, measure });
  assert.deepEqual([said.length, more], [2, false]);
});

test("a mark never goes back, and one folder has a place of its own", async () => {
  const marks = new Marks(join(home, "marks-2.json"), silentLogger);
  const read = async (at: string, programs: OtherProgram[], upTo: number) =>
    marks.done("mira", await marks.give(at, programs, { from: 1, upTo }));
  assert.ok(await read("mira", ["codex"], 9));
  assert.ok(await read("mira", ["codex", "claude-code"], 5));
  assert.ok(await read(placeIn("mira", "shop"), ["codex"], 20));
  const now = marks.of("mira", ["codex", "claude-code"], 1).marks;
  assert.deepEqual([...now.values()], [9, 5]);
});

const measure = ({ text }: Said) => text.length;
const piLine = (time: number, text: string) =>
  JSON.stringify({
    ...{ type: "message", timestamp: new Date(time).toISOString() },
    message: { role: "user", content: text },
  });
const piHead = (id: number) =>
  JSON.stringify({ type: "session", id: uuid(id), timestamp: at(0) });
const piFile = (id: number) =>
  `.pi/agent/sessions/--work-late--/2026_${uuid(id)}.jsonl`;

test("a file that is still being written gives each message once, whole", async () => {
  const now = Date.now();
  put(piFile(30), "");
  const since = new Map<OtherProgram, number>([["pi", now - 60_000]]);
  const next = () => library.after(since, { size: 1000, measure });
  assert.equal((await next()).upTo, undefined);
  // It had no beginning a moment ago. Now a line is there in half, and another program wrote something later.
  const line = piLine(now - 30_000, "Half\u2028and half.");
  put(piFile(30), `${piHead(30)}\n${line.slice(0, 60)}`);
  put(piFile(31), `${piHead(31)}\n${piLine(now, "Just now.")}\n`);
  assert.equal((await next()).upTo, undefined);
  put(piFile(30), `${piHead(30)}\n${line}\nno json\n`);
  assert.deepEqual(
    (await next()).said.map(({ text }) => text),
    ["Half\u2028and half."],
  );
});

test("a conversation whose messages have no times of their own is given in parts too", async () => {
  const from = Date.parse(at(0));
  const first = await library.after(new Map([["antigravity", from]]), {
    ...{ size: 3, measure },
  });
  assert.deepEqual(
    first.said.map(({ text }) => text),
    ["Größer!"],
  );
  assert.equal(first.more, true);
  const rest = await library.after(
    new Map([["antigravity", first.upTo as number]]),
    { size: 3, measure },
  );
  assert.deepEqual(
    rest.said.map(({ text }) => text),
    ["Blau."],
  );
});
