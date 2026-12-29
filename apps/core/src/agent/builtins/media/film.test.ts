// `make_video` through a running Core, with a stand-in for the service that makes it.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  MediaInfo,
  Project,
  SpendingState,
} from "@workstation/protocol";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import type { Engine, Film, Filming } from "../../../models/media/engine.ts";
import { EventStream, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { mediaTools } from "../lent.ts";
import { filmPace } from "./film.ts";

let s: ScriptedCore;
let id: number;
let folder: string;
let films: { film: Film; key: string }[] = [];
let stopped: string[] = [];
let looks: (Filming | Error)[] = [];
const standIn: Engine = {
  id: "stand-in/film",
  name: "Stand-in",
  studio: "Films",
  films: {
    free: false,
    price: async ({ seconds = 5, shape }) => {
      if (shape === "1:1") throw new Error("It makes no squares.");
      return seconds * 0.1;
    },
    start: async (film, key) => `job-${films.push({ film, key })}`,
    look: async () => {
      const now = looks.length > 1 ? looks.shift() : looks[0];
      if (now === undefined || now instanceof Error)
        throw now ?? new Error("Nothing");
      return now;
    },
    stop: async (job) => {
      stopped.push(job);
      return false;
    },
  },
};

beforeAll(async () => {
  filmPace.ms = 20;
  s = await scriptedCore();
  folder = join(s.base, "films");
  await mkdir(folder);
  const { id: project } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Films",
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
beforeEach(() => {
  films = [];
  stopped = [];
});

const card = () =>
  until(async () =>
    (await s.workspace()).questions?.find((item) => item.state === "pending"),
  );
const answer = async (value: boolean) => {
  const { callId } = await card();
  await s.request("POST", `/api/conversations/${id}/answer`, {
    callId,
    answer: { outcome: "answered", value },
  });
};
const spent = async () =>
  (await s.request<SpendingState>("GET", "/api/usage/spending")).body.today;

test("an add-on's engine is used once the owner picks it", async () => {
  mediaTools.media?.bring("films", [standIn]);
  const info = (await s.request<MediaInfo>("GET", "/api/media")).body;
  assert.equal(info.using.films, undefined);
  assert.deepEqual(info.engines, [
    {
      id: "stand-in/film",
      name: "Stand-in",
      kind: "studio",
      key: false,
      studio: "Films",
      films: {},
    },
  ]);
  assert.match(mediaTools.media?.missing("films") ?? "", /makes videos/);
  const picked = await s.request<MediaInfo>("PUT", "/api/media/using", {
    job: "films",
    engine: "stand-in/film",
  });
  assert.equal(picked.body.using.films, "stand-in/film");
});

test("the card shows the cost, and the video is saved and counted once it is there", async () => {
  looks = [
    { state: "working", share: 0.4 },
    new Error("The network is away."),
    {
      state: "done",
      film: { type: "video/mp4", data: Buffer.from("a film") },
      cost: 0.75,
    },
  ];
  const made = s.tool(id, "make_video", {
    prompt: "A harbour at dawn",
    to: "clips/harbour",
    seconds: 8,
    shape: "16:9",
  });
  const question = await card();
  assert.equal(question.question.title, "Make a video for about $0.80?");
  assert.match(question.question.message ?? "", /Stand-in, 8 seconds, 16:9/);
  assert.equal(films.length, 0);
  await answer(true);
  const said = await made;
  assert.match(
    said.text,
    /Saved clips\/harbour\.mp4, made by Stand-in for \$0\.75/,
  );
  assert.equal(
    await readFile(join(folder, "clips/harbour.mp4"), "utf8"),
    "a film",
  );
  assert.equal(films.length, 1);
  assert.equal(await spent(), 0.75);
});

test("a no makes nothing, and what it cannot make is said before the card", async () => {
  const made = s.tool(id, "make_video", { prompt: "A cat", to: "cat.mp4" });
  await answer(false);
  assert.match((await made).text, /did not agree/);
  const square = await s.tool(id, "make_video", {
    prompt: "A cat",
    to: "cat.mp4",
    shape: "1:1",
  });
  assert.match(square.text, /Stand-in: It makes no squares/);
  assert.equal(films.length, 0);
});

test("a failed one says why, and costs what the service says", async () => {
  looks = [
    { state: "failed", why: "The description was refused.", cost: 0.05 },
  ];
  const made = s.tool(id, "make_video", { prompt: "A dog", to: "dog.mp4" });
  await answer(true);
  assert.match((await made).text, /made no video: The description was refused/);
  assert.equal((await spent())?.toFixed(2), "0.80");
});

test("Stop stops it there, and what is paid all the same counts", async () => {
  looks = [{ state: "working" }];
  const events = await EventStream.open(s.core.url, s.cookie, id);
  void s
    .tool(id, "make_video", { prompt: "A bird", to: "bird.mp4" })
    .catch(() => {});
  await answer(true);
  // What it is at is seen while the call sleeps.
  await until(() =>
    events.events.some(
      (event) =>
        event.type === "live" &&
        event.live.tools.some(
          (tool) =>
            tool.status === "sleeping" &&
            tool.output?.text.includes("is making it"),
        ),
    ),
  );
  events.close();
  await s.request("POST", `/api/conversations/${id}/stop`, {});
  await until(() => stopped.length > 0);
  await until(async () => (await spent())?.toFixed(2) === "1.30");
});
