// The `transcribe` tool and dictation, through a running Core with a program as the engine.
import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  MediaInfo,
  Project,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { written } from "./tool.ts";

let s: ScriptedCore;
let id: number;
let folder: string;

beforeAll(async () => {
  s = await scriptedCore();
  folder = join(s.base, "calls");
  await mkdir(folder);
  const { id: project } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Calls",
      folders: [folder],
    })
  ).body;
  const { sections } = await s.workspace();
  id = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: sections.find((item) => item.projectId === project)?.id,
    })
  ).body.id;
});
afterAll(() => s.close());

test("a recording becomes a text file beside it, once there is an engine", async () => {
  await writeFile(join(folder, "call.mp3"), "not really sound");
  const { body } = await s.request<MediaInfo>(
    "PUT",
    "/api/media/engines/mine",
    {
      name: "Mine",
      kind: "program",
      hears: { command: 'echo "heard: $(cat "$SOUND")"' },
    },
  );
  assert.equal(body.using.hears, "mine");
  const said = await s.tool(id, "transcribe", { path: "call.mp3" });
  assert.match(said.text, /Saved call\.mp3\.txt, heard by Mine/);
  assert.equal(
    await readFile(join(folder, "call.mp3.txt"), "utf8"),
    "heard: not really sound\n",
  );
  const text = await s.tool(id, "transcribe", { path: "notes.md" });
  assert.match(text.text, /not sound or video/);
});

test("the message box sends sound and gets its text", async () => {
  const send = (type: string) =>
    fetch(`${s.core.url}/api/media/hear`, {
      method: "POST",
      headers: {
        cookie: s.cookie,
        origin: s.core.url,
        "content-type": type,
      },
      body: "hello",
    });
  assert.deepEqual(await (await send("audio/wav")).json(), {
    text: "heard: hello",
  });
  assert.equal((await send("text/plain")).status, 415);
});

test("an agent, the page and a studio have a text read aloud", async () => {
  const { body } = await s.request<MediaInfo>(
    "PUT",
    "/api/media/engines/voice",
    {
      name: "Voice",
      kind: "program",
      speaks: {
        command: '(printf "RIFF0000WAVE"; cat) > "$OUT"',
      },
    },
  );
  assert.deepEqual(body.using, { hears: "mine", speaks: "voice" });
  const said = await s.tool(id, "speak", {
    text: "Hello there",
    to: "intro.mp3",
  });
  assert.match(said.text, /Saved intro\.wav, read by Voice/);
  assert.equal(
    await readFile(join(folder, "intro.wav"), "utf8"),
    "RIFF0000WAVEHello there",
  );
  const read = await fetch(`${s.core.url}/api/media/speak`, {
    method: "POST",
    headers: {
      cookie: s.cookie,
      origin: s.core.url,
      "content-type": "application/json",
    },
    body: JSON.stringify({ text: "Yes" }),
  });
  assert.equal(read.headers.get("content-type"), "audio/wav");
  assert.equal(await read.text(), "RIFF0000WAVEYes");

  await cp(
    join(import.meta.dirname, "../../../apps/studios/fixtures/site"),
    join(s.core.data.studioCode, "site"),
    { recursive: true },
  );
  await s.request("PUT", "/api/studio-folders", { folders: [] });
  await s.request("PUT", "/api/studios/site", { enabled: true });
  const studio = await s.request("POST", "/api/studios/site/api/sound", "Hey");
  assert.deepEqual(studio.body, {
    type: "audio/wav",
    said: "heard: RIFF0000WAVEHey",
  });
});

test("turns are written with their time and speaker", () => {
  assert.equal(written("One.", [{ start: 0, end: 1, text: "One." }]), "One.");
  assert.equal(
    written("", [
      { start: 0, end: 1, speaker: "Speaker 1", text: "Hi." },
      { start: 3725, end: 3726, text: "Yes." },
    ]),
    "[00:00:00] Speaker 1: Hi.\n[01:02:05] Yes.",
  );
});
