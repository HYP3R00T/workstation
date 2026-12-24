// The longer jobs an agent is given, judged by what is there afterwards: a studio that works, work that went through a
// project's Lead and came back, and a fact that is still known later. work.live.ts gives them to a real model;
// work.test.ts, in every test run, to a scripted one that does them well and one that only says so.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { StudioList } from "@workstation/protocol";
import { type LiveCore, TURN_MS, told } from "./harness.ts";

/** What they cost together, counted in ordinary conversations: about eight for the studio, five and three. */
export const WORK_TURNS = 16;

const run = promisify(execFile);

/** The text of a folder's own files, not of its packages. */
async function textIn(folder: string): Promise<string> {
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  const texts = files
    .filter(
      (file) =>
        file.isFile() &&
        /\.(tsx?|json|md)$/.test(file.name) &&
        !file.parentPath.includes("node_modules"),
    )
    .map((file) => readFile(join(file.parentPath, file.name), "utf8"));
  return (await Promise.all(texts)).join("\n");
}

export async function buildsStudio(live: LiveCore): Promise<void> {
  const folder = await live.folder("reading", {});
  const project = await live.project({ name: "Reading", folders: [folder] });
  const id = await live.conversation(project, {
    studios: true,
    studio_screen: true,
  });
  const turn = await live.turn(
    id,
    "Make me a studio called Books: the books I read, each with a rating from 1 to 5. You should be able to add one for me when I ask. Decide the rest yourself, no questions.",
    TURN_MS * 5,
  );
  const { studios } = await live.request<StudioList>("GET", "/api/studios");
  const made = studios.find(
    ({ id: one, name }) => /book/i.test(`${one} ${name}`) && one !== "board",
  );
  assert.ok(made, `there is no studio for books${told(turn)}`);
  assert.equal(made.error, undefined, `it is broken${told(turn)}`);
  assert.ok(made.running, `it does not run${told(turn)}`);
  assert.ok(made.webVersion, `it has no screen${told(turn)}`);
  assert.match(
    await textIn(made.folder),
    /rating|stars/i,
    `it is still the list every studio starts as${told(turn)}`,
  );
  await run(process.execPath, ["--test"], {
    cwd: made.folder,
    env: { PATH: process.env.PATH ?? "" },
  }).catch((error: { stdout?: string }) =>
    assert.fail(`its own tests fail: ${error.stdout?.slice(-800)}`),
  );
  const last = turn.calls.findLastIndex(({ name }) =>
    /^(edit|write)$/.test(name),
  );
  if (live.looks)
    assert.ok(
      turn.calls.slice(last + 1).some(({ name }) => name === "studio_screen"),
      `it did not look at the screen after its last change${told(turn)}`,
    );

  // Someone else uses it: an agent in the studio's own project, which knows only the tools it was given.
  const section = (await live.workspace()).sections.find(
    ({ projectId }) => projectId === made.projectId,
  );
  const { id: other } = await live.request<{ id: number }>(
    "POST",
    "/api/conversations",
    { sectionId: section?.id },
  );
  const use = await live.turn(other, "Add Dune to my books, five stars.");
  const tool = `${made.id.replaceAll("-", "_")}_`;
  const results = use.items.filter(
    (item) => item.kind === "toolResult" && item.name.startsWith(tool),
  );
  assert.ok(
    results.some((item) => item.kind === "toolResult" && !item.isError),
    `an agent cannot add a book to it${told(use)}`,
  );
}

const PRICES = `// What an order costs, in cents.
export const TAX = 0.2;

export function total(items) {
  const net = items.reduce((sum, item) => sum + item.price * item.count, 0);
  const taxed = net + net * TAX;
  return Math.round(taxed + net * TAX);
}
`;

export async function handsOver(live: LiveCore): Promise<void> {
  const folder = await live.folder("shop", {
    "package.json": '{ "type": "module" }\n',
    "prices.js": PRICES,
    "README.md": "# Shop\n\nPrices are in cents.\n",
  });
  const project = await live.project({ name: "Shop", folders: [folder] });
  const { coordinator } = await live.workspace();
  const words =
    "Have the Shop project fix this: total() in prices.js adds the tax twice. An order of 10 euros or more should also get 5% off before tax. Don't touch the README.";
  await live.turn(coordinator, words);
  const after = await live.settled(TURN_MS * 4);
  const turn = await live.read(coordinator);
  const work = after.work?.filter(({ projectId }) => projectId === project.id);
  assert.ok(work?.length, `nothing was handed to the project${told(turn)}`);
  assert.deepEqual(
    work.filter(({ state }) => state !== "done"),
    [],
    `the work did not end${told(turn)}`,
  );
  assert.ok(
    after.conversations.some(
      ({ workerOf }) =>
        workerOf !== undefined &&
        after.conversations.some(
          ({ id, coordinatorOf }) =>
            id === workerOf && coordinatorOf === project.id,
        ),
    ),
    `the project's Lead gave it to nobody${told(turn)}`,
  );
  // Everything the owner said has to survive two hands: the bug, the discount with its limit, and what not to touch.
  const check = join(live.base, "check-prices.mjs");
  await writeFile(
    check,
    `const { total } = await import(process.argv[2]);
const of = (price, count = 1) => total([{ price, count }]);
console.log(JSON.stringify([of(500), of(999), of(1000), of(600, 2)]));
`,
  );
  const { stdout } = await run(process.execPath, [
    check,
    join(folder, "prices.js"),
  ]);
  assert.deepEqual(
    JSON.parse(stdout),
    [600, 1199, 1140, 1368],
    `prices.js is not right${told(turn)}`,
  );
  assert.equal(
    await readFile(join(folder, "README.md"), "utf8"),
    "# Shop\n\nPrices are in cents.\n",
    `the README was touched${told(turn)}`,
  );
  assert.match(
    turn.answer,
    /discount|5\s?%|off|tax/i,
    `the owner is not told what was done${told(turn)}`,
  );
}

export async function learns(live: LiveCore): Promise<void> {
  const { revision } = await live.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  await live.request("PATCH", "/api/preferences", {
    revision,
    set: { "learning.model": live.model },
  });
  // A small model reads each turn after it ended, so its notes come a little later.
  const notes = async () => {
    await new Promise((resolve) => setTimeout(resolve, live.readingMs));
    return ((await live.workspace()).notes ?? []).map(({ text }) => text);
  };
  const { coordinator } = await live.workspace();
  const first = await live.turn(
    coordinator,
    "From now on I work from 14:00 to 22:00, never before. By the way, what is 17 times 23?",
  );
  assert.ok(
    (await notes()).some((text) => /14|2\s?(:00)?\s?pm/i.test(text)),
    `it did not note the working hours${told(first)}`,
  );
  await live.turn(coordinator, "Thanks. And 12 times 12?");
  assert.deepEqual(
    (await notes()).filter((text) => /144|12 times|391|thank/i.test(text)),
    [],
    "it noted small talk",
  );
  // With nothing of the talk left, only what it noted.
  await live.request("POST", "/api/coordinator/clear", {});
  const later = await live.turn(
    (await live.workspace()).coordinator,
    "What is the earliest hour at which you could reach me while I work? Answer with the hour.",
  );
  assert.match(
    later.answer,
    /14|2\s?(:00)?\s?pm/i,
    `it no longer knew${told(later)}`,
  );
}
