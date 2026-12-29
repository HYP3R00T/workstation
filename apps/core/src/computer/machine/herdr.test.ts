// Open in terminal with Herdr, against a stand-in for its command line that keeps its spaces in a file.
import assert from "node:assert/strict";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { onTestFinished, test } from "vitest";
import { HERDR } from "./herdr.ts";
import { findOpenInApps, openIn } from "./open-in.ts";

const STAND_IN = `#!${process.execPath}
const fs = require("node:fs");
const file = __dirname + "/state.json";
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const [what, name, json] = process.argv.slice(2);
if (what === undefined) { state.open = true; save(); process.exit(0); }
if (!state.open) process.exit(2);
if (what === "ls") { state.asked++; save(); if (state.asked < 3) state.spaces = []; console.log(JSON.stringify({ spaces: state.spaces })); process.exit(0); }
const args = JSON.parse(json);
if (args.folder?.endsWith("refused")) { console.log('{"error":"no such place"}'); process.exit(1); }
state.done.push([name, args]);
if (name === "space.new") state.spaces.push({ id: "sp" + state.spaces.length, folder: args.folder, machine: null });
save();
console.log("{}");
`;

async function herdr(open: boolean, had: object[] = []) {
  const base = await mkdtemp(join(tmpdir(), "ws-herdr-"));
  const { PATH: path = "", DISPLAY: screen } = process.env;
  onTestFinished(async () => {
    process.env.PATH = path;
    if (screen === undefined) delete process.env.DISPLAY;
    else process.env.DISPLAY = screen;
    await rm(base, { recursive: true, force: true });
  });
  await writeFile(join(base, HERDR), STAND_IN);
  await chmod(join(base, HERDR), 0o755);
  const state = join(base, "state.json");
  const elsewhere = { id: "far", folder: join(base, "app"), machine: "vps" };
  await writeFile(
    state,
    JSON.stringify({
      open,
      // A window that was closed first has none, and then those it had.
      asked: open ? 9 : 0,
      spaces: [elsewhere, ...had.map((space) => ({ ...space, machine: null }))],
      done: [],
    }),
  );
  process.env.PATH = [base, path].join(delimiter);
  process.env.DISPLAY = ":none";
  const folder = async (name: string) => {
    await mkdir(join(base, name));
    return join(base, name);
  };
  const done = async () => JSON.parse(await readFile(state, "utf8")).done;
  return { folder, done };
}

test("is found, and makes one space for a folder, then shows it again", async () => {
  const { folder, done } = await herdr(true);
  assert.ok(
    (await findOpenInApps()).terminals.some((app) => app.name === "Herdr"),
  );
  const app = await folder("app");
  // Together, as a double click does.
  await Promise.all([
    openIn("terminal", app, "", HERDR),
    openIn("terminal", app, "", HERDR),
  ]);
  assert.deepEqual(await done(), [
    ["space.new", { name: "app", folder: app }],
    ["space.select", { id: "sp1" }],
  ]);
});

test("opens a closed window first, and waits for the spaces it had", async () => {
  const { done } = await herdr(false, [{ id: "had", folder: tmpdir() }]);
  await openIn("terminal", tmpdir(), "", HERDR);
  assert.deepEqual(await done(), [["space.select", { id: "had" }]]);
});

test("says why Herdr refused", async () => {
  const { folder } = await herdr(true);
  const refused = await folder("refused");
  await assert.rejects(
    openIn("terminal", refused, "", HERDR),
    /Herdr could not open it: no such place\./,
  );
});
