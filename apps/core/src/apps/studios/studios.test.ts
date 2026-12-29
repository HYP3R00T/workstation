// The studio loader in a running Core: switching a studio on makes its project and runs its Core part; its routes,
// storage, events, tool, conversations and screens work; a change reloads it; a broken change keeps the last good one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ConversationInfo,
  ConversationSetup,
  Item,
  StudioInfo,
  StudioList,
  StudioProblems,
  StudioSave,
  StudioWeb,
  ToolCatalog,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";

const FIXTURE = fileURLToPath(new URL("./fixtures/hello", import.meta.url));

describe("studios in a running Core", () => {
  let base: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;

  const request = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (response.headers.get("content-type")?.includes("json")
        ? JSON.parse(text)
        : text) as T,
    };
  };

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-studios-"));
    folder = join(base, "mine", "hello");
    await cp(FIXTURE, folder, { recursive: true });
    const file = join(folder, "studio.json");
    const manifest = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...manifest, asksAgents: true }));
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      userHome: join(base, "home"),
      studios: { watch: false },
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("a studio found in an extra folder starts when switched on, with a project of its own", async () => {
    const listed = await request<StudioList>("PUT", "/api/studio-folders", {
      folders: [join(base, "mine")],
    });
    const found = listed.body.studios.find((item) => item.id === "hello");
    assert.equal(found?.enabled, false);
    assert.equal(found?.running, false);
    // It asks for something, so it waits for a yes to exactly that.
    const waits = await request<StudioInfo>("PUT", "/api/studios/hello", {
      enabled: true,
    });
    assert.equal(waits.body.running, false);
    assert.equal(waits.body.webVersion, undefined);
    assert.match(waits.body.error ?? "", /waits for your yes/);
    const on = await request<StudioInfo>("PUT", "/api/studios/hello", {
      enabled: true,
      agreed: waits.body.asks?.mark,
    });
    assert.equal(on.status, 200);
    assert.equal(on.body.running, true, on.body.error);
    assert.equal(on.body.webVersion, 1, on.body.error);
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const project = workspace.projects.find((item) => item.studio === "hello");
    assert.equal(project?.id, on.body.projectId);
    assert.deepEqual(project?.folders, [folder]);
  });

  test("its routes keep data in its storage, and its screens are built with the app's shared modules", async () => {
    assert.deepEqual(
      (await request("GET", "/api/studios/hello/api/count")).body,
      {
        count: 0,
        greeting: "Hello",
      },
    );
    assert.deepEqual(
      (await request("POST", "/api/studios/hello/api/count")).body,
      { count: 1 },
    );
    const data = join(core.data.studioData, "hello", "count.json");
    assert.equal(JSON.parse(await readFile(data, "utf8")), 1);
    assert.equal(
      (await request("GET", "/api/studios/hello/api/nothing")).status,
      404,
    );
    const { code, css, media } = (
      await request<StudioWeb>("GET", "/api/studios/hello/web")
    ).body;
    assert.match(code, /__workstationStudio_hello/);
    assert.match(code, /__workstationShared\["react"\]/);
    assert.doesNotMatch(code, /function useState/);
    assert.match(css, /\.text-2xl\b/);
    assert.match(css, /\.tabular-nums\b/);
    // Its frame has no sign-in: this key shows the studio's own media, and nothing else.
    await writeFile(join(core.data.studioData, "hello", "dot.png"), "a dot");
    const show = async (address: string, path: string) =>
      (await fetch(`${core.url}${address}${encodeURIComponent(path)}`)).status;
    const dot = join(core.data.studioData, "hello", "dot.png");
    assert.equal(await show(media, dot), 200);
    assert.notEqual(await show(media.replace("hello", "video"), dot), 200);
    assert.equal(await show(media.replace(/.\?path=/, "?path="), dot), 401);
    assert.notEqual(await show(media, core.home.token), 200);
  });

  test("a picture it keeps in its data folder is shown", async () => {
    const { projectId } = (
      await request<StudioInfo>("PUT", "/api/studios/hello", { enabled: true })
    ).body;
    const path = join(core.data.studioData, "hello", "cover.png");
    await writeFile(path, "a picture");
    const shown = await fetch(
      `${core.url}/api/files/media?${new URLSearchParams({ project: projectId ?? "", path })}`,
      { headers: { cookie } },
    );
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get("content-type"), "image/png");
  });

  test("media in its project's folders is sent in the ranges a player asks for", async () => {
    const media = join(base, "media");
    await mkdir(media, { recursive: true });
    await writeFile(
      join(media, "clip.mp4"),
      Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)),
    );
    await writeFile(join(media, "notes.txt"), "not media");
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const project = workspace.projects.find((item) => item.studio === "hello");
    assert.ok(project);
    await request("PATCH", `/api/projects/${project.id}`, {
      folders: [...project.folders, media],
    });
    const url = (path: string) =>
      `${core.url}/api/files/media?${new URLSearchParams({ project: project.id, path })}`;
    const whole = await fetch(url(join(media, "clip.mp4")), {
      headers: { cookie },
    });
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-type"), "video/mp4");
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.equal((await whole.arrayBuffer()).byteLength, 1000);
    const part = await fetch(url(join(media, "clip.mp4")), {
      headers: { cookie, range: "bytes=10-19" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 10-19/1000");
    assert.deepEqual(
      [...new Uint8Array(await part.arrayBuffer())],
      [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
    );
    const tail = await fetch(url(join(media, "clip.mp4")), {
      headers: { cookie, range: "bytes=-5" },
    });
    assert.equal(tail.headers.get("content-range"), "bytes 995-999/1000");
    await tail.arrayBuffer();
    const past = await fetch(url(join(media, "clip.mp4")), {
      headers: { cookie, range: "bytes=1000-" },
    });
    assert.equal(past.status, 416);
    const text = await fetch(url(join(media, "notes.txt")), {
      headers: { cookie },
    });
    assert.equal(text.status, 415);
    await text.text();
    const outside = await fetch(url("/etc/hostname"), { headers: { cookie } });
    assert.equal(outside.status, 404);
    await outside.text();
  });

  test("its tool is on in its project, and off elsewhere until switched on", async () => {
    const studio = (await request<StudioInfo>("GET", "/api/studios/hello"))
      .body;
    const tools = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const group = tools.groups.find((item) => item.id === "studio:hello");
    assert.equal(group?.projectId, studio.projectId);
    assert.deepEqual(
      group?.tools.map((tool) => tool.name),
      ["hello_greet", "hello_add"],
    );
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === studio.projectId,
    );
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
        message: {
          clientId: randomUUID(),
          text: 'call the tool hello_greet {"name":"Ada"}',
        },
      })
    ).body.id;
    const result = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "hello_greet",
        )?.output.text,
      30_000,
      "the greeting",
    );
    assert.equal(result, "Hello, Ada!");
    // Elsewhere it is there to switch on, and off until someone does.
    const elsewhere = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    const greet = async () =>
      (
        await request<ConversationSetup>(
          "GET",
          `/api/conversations/${elsewhere}/setup`,
        )
      ).body.groups
        .find((item) => item.id === "studio:hello")
        ?.tools.find((tool) => tool.name === "hello_greet");
    assert.equal((await greet())?.enabled, false);
    assert.equal((await greet())?.unavailable, undefined);
    await request("PUT", "/api/tools", { tools: { hello_greet: true } });
    assert.equal((await greet())?.enabled, true);
    // Off for the machine is off elsewhere: its own project keeps it.
    const { defaults } = (
      await request<ToolCatalog>("PUT", "/api/tools", {
        tools: { hello_greet: false },
      })
    ).body;
    assert.equal(defaults.hello_greet, undefined);
    assert.equal((await greet())?.enabled, false);
  });

  test("its conversations are found again by key, and its messages come from the studio", async () => {
    const first = (
      await request<{ id: number }>("POST", "/api/studios/hello/api/ask", {
        key: "ep1",
        text: "short hello",
      })
    ).body;
    const again = (
      await request<{ id: number }>("POST", "/api/studios/hello/api/ask", {
        key: "ep1",
        text: "short again",
      })
    ).body;
    assert.equal(again.id, first.id);
    const other = (
      await request<{ id: number }>("POST", "/api/studios/hello/api/ask", {
        key: "ep2",
        text: "short other",
      })
    ).body;
    assert.notEqual(other.id, first.id);
    const items = await until(
      async () => {
        const all = await allItems(core.url, cookie, 100, first.id);
        return all.filter((item) => item.kind === "user").length >= 2
          ? all
          : undefined;
      },
      30_000,
      "both messages",
    );
    const user = items.find(
      (item): item is Extract<Item, { kind: "user" }> => item.kind === "user",
    );
    assert.equal(user?.from?.source.kind, "studio");
    assert.equal(user?.from?.trust, "system");
    const listed = (
      await request<{ key: string }[]>(
        "GET",
        "/api/studios/hello/api/conversations",
      )
    ).body;
    assert.deepEqual(listed.map((item) => item.key).sort(), ["ep1", "ep2"]);
    // The project's coordinator reads of it when it next answers, and no turn of it starts for that.
    const { projects } = (await request<Workspace>("GET", "/api/workspace"))
      .body;
    const project = projects.find((item) => item.studio === "hello");
    const lead = (
      await request<{ id: number }>(
        "POST",
        `/api/projects/${project?.id}/coordinator`,
        {},
      )
    ).body.id;
    const told = await until(
      async () => {
        const said = JSON.stringify(
          (await request("GET", `/api/conversations/${lead}/setup`)).body,
        );
        return /Asked about ep1: answered/.test(said) &&
          /Asked about ep2: answered/.test(said)
          ? said
          : undefined;
      },
      30_000,
      "the note on both",
    );
    assert.match(told, /Short answer to/i);
    assert.deepEqual(await allItems(core.url, cookie, 100, lead), []);
  });

  test("a change reloads it, a broken change keeps the last good one, and switching off takes it all back", async () => {
    const index = join(folder, "core", "greeting.ts");
    await writeFile(index, 'export const GREETING = "Hi";\n');
    let info = (await request<StudioInfo>("POST", "/api/studios/hello/reload"))
      .body;
    assert.equal(info.error, undefined);
    assert.equal(
      (
        await request<{ greeting: string }>(
          "GET",
          "/api/studios/hello/api/count",
        )
      ).body.greeting,
      "Hi",
    );
    await writeFile(index, "export const GREETING = ;\n");
    info = (await request<StudioInfo>("POST", "/api/studios/hello/reload"))
      .body;
    assert.match(info.error ?? "", /did not load/);
    assert.equal(info.running, true);
    assert.equal(
      (
        await request<{ greeting: string }>(
          "GET",
          "/api/studios/hello/api/count",
        )
      ).body.greeting,
      "Hi",
    );
    const { problems } = (
      await request<StudioProblems>("GET", "/api/studios/hello/problems")
    ).body;
    assert.equal(problems[0]?.kind, "build");
    assert.match(problems[0]?.message ?? "", /greeting\.ts/);
    const saves = async () =>
      (
        await request<{ saves: StudioSave[] }>(
          "GET",
          "/api/studios/hello/saves",
        )
      ).body.saves;
    // How it was at first and once it said Hi; the broken one never worked.
    const [hi, first] = await saves();
    assert.deepEqual(hi?.files, ["core/greeting.ts"]);
    assert.equal(hi?.now, undefined);
    for (const [save, greeting] of [
      [hi, "Hi"],
      [first, "Hello"],
    ] as const) {
      const back = await request<{ left: string[] }>(
        "POST",
        `/api/studios/hello/saves/${save?.id}/back`,
        {},
      );
      assert.deepEqual(back.body, { left: [] });
      const now = await request<{ greeting: string; error?: string }>(
        "GET",
        "/api/studios/hello/api/count",
      );
      assert.equal(now.body.greeting, greeting);
    }
    const kept = await saves();
    assert.equal(kept[0]?.now, true);
    assert.ok(kept.some(({ worked }) => !worked));
    const off = (
      await request<StudioInfo>("PUT", "/api/studios/hello", { enabled: false })
    ).body;
    assert.equal(off.running, false);
    assert.equal(
      (await request("GET", "/api/studios/hello/api/count")).status,
      404,
    );
    const tools = (await request<ToolCatalog>("GET", "/api/tools")).body;
    assert.equal(
      tools.groups.some((item) => item.id === "studio:hello"),
      false,
    );
  });
});
