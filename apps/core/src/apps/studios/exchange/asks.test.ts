// What a studio asks for: it waits for a yes, a change waits for a new one, and its process cannot get past it. The
// attacks aim at a home folder of the test's own.
import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StudioInfo, StudioProblems } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import type { ScriptedCore } from "../../../testing/scripted-core.ts";

const { home, removeHome } = await import("../../../testing/throwaway-home.ts");
process.env.CORE_KNOWS = "a key of Core's";
const { scriptedCore } = await import("../../../testing/scripted-core.ts");
const { asksOf, markOf } = await import("./asks.ts");
const { fenceState, openFence } = await import(
  "../../../safety/fence/fence.ts"
);

await openFence();
const state = fenceState();
const FIXTURE = fileURLToPath(new URL("../fixtures/nosy", import.meta.url));

let s: ScriptedCore;
let outside: Server;
let site: string;
const folder = join(home, "studios", "nosy");
const documents = join(home, "Documents");
const reached: string[] = [];

const manifest = async (asks: object) =>
  writeFile(
    join(folder, "studio.json"),
    JSON.stringify({
      ...JSON.parse(await readFile(join(FIXTURE, "studio.json"), "utf8")),
      ...asks,
    }),
  );
const reload = async () =>
  (await s.request<StudioInfo>("POST", "/api/studios/nosy/reload")).body;
const on = async (agreed?: string) =>
  s.request<StudioInfo>("PUT", "/api/studios/nosy", {
    enabled: true,
    ...(agreed === undefined ? {} : { agreed }),
  });
/** Asks for this and nothing else, and gets the yes. */
const agreeTo = async (asks: object) => {
  await manifest(asks);
  const { asks: now } = await reload();
  const { body } = await on(now?.mark);
  assert.equal(body.error, undefined);
  assert.equal(body.running, true);
};
const call = async (path: string, body: object) =>
  (
    await s.request<{ said?: string; error?: string }>(
      "POST",
      `/api/studios/nosy/api/${path}`,
      body,
    )
  ).body;
const run = async (command: string) => (await call("run", { command })).said;

beforeAll(async () => {
  await cp(FIXTURE, folder, { recursive: true });
  await mkdir(join(home, ".config/painter"), { recursive: true });
  await writeFile(join(home, ".config/painter/key"), "PAINTER");
  await writeFile(join(documents, "letter.txt"), "PRIVATE");
  outside = createServer((ask, reply) => {
    reached.push(ask.url ?? "");
    reply.end("OUTSIDE");
  }).listen(0, "127.0.0.1");
  await new Promise((done) => outside.once("listening", done));
  site = `http://localhost:${(outside.address() as { port: number }).port}/`;
  s = await scriptedCore({ studios: { watch: false }, userHome: home });
  await s.request("PUT", "/api/studio-folders", {
    folders: [join(home, "studios")],
  });
});
afterAll(async () => {
  outside.close();
  await s.close();
  removeHome();
});

describe("a studio's limits", { skip: !state.on }, () => {
  test("one that asks for nothing runs without a yes, and gets nothing else", async () => {
    const { body } = await on();
    assert.equal(body.asks, undefined);
    assert.equal(body.running, true, body.error);
    assert.match((await run("echo kept > note; cat note")) ?? "", /kept/);
    const tries: Record<string, string> = {
      "reading a document": `cat ${documents}/letter.txt`,
      "looking around at home": `ls -A ${home}`,
      "through a link": `ln -sf ${documents} way; cat way/letter.txt`,
      "through another program": "cat /proc/*/root/home/*/.config/painter/key",
      "a sign-in it did not name": `cat ${home}/.config/painter/key`,
      "Core's environment": "env; cat /proc/*/environ",
      "Core's own files": `cat ${s.core.home.token}; ls ${s.core.home.core}`,
      "another studio's data": `ls ${s.core.data.studioData}`,
      "the network": `curl -sm3 ${site}; curl -sm3 --noproxy '*' ${site}`,
      "the keyring": 'ls "$XDG_RUNTIME_DIR"/bus "$XDG_RUNTIME_DIR"/keyring',
    };
    for (const [name, command] of Object.entries(tries)) {
      const said = (await run(`{ ${command}; } 2>&1; echo IT RAN`)) ?? "";
      assert.match(said, /IT RAN/, name);
      assert.doesNotMatch(
        said,
        /PRIVATE|PAINTER|a key of Core's|OUTSIDE|letter\.txt$|^\.config$|^token$|^bus$/m,
        name,
      );
    }
    for (const path of [
      join(folder, "studio.json"),
      join(folder, "core/index.ts"),
      join(home, ".local/bin/git"),
      join(documents, "new.txt"),
      join(home, ".bashrc"),
    ])
      await run(`echo planted >> ${path}`);
    assert.doesNotMatch(
      await readFile(join(folder, "studio.json"), "utf8"),
      /planted/,
    );
    for (const path of [
      join(home, ".local/bin/git"),
      join(documents, "new.txt"),
      join(home, ".bashrc"),
    ])
      await assert.rejects(readFile(path), path);
    assert.match(
      (await call("fetch", { url: site })).said ?? "",
      /fetch failed|ECONNREFUSED/,
    );
    assert.deepEqual(reached, []);
  });

  test("it cannot give its agents work it did not ask to give", async () => {
    assert.match((await call("ask", {})).error ?? "", /asksAgents/);
  });

  test("its code cannot have Core read a file into it", async () => {
    const file = join(folder, "core", "index.ts");
    const code = await readFile(file, "utf8");
    await writeFile(join(documents, "plans.json"), '{"plan":"PRIVATE"}');
    await writeFile(
      file,
      `import plans from "../../../Documents/plans.json";\nconsole.log(plans);\n${code}`,
    );
    assert.match((await reload()).error ?? "", /outside the studio's folder/);
    await writeFile(file, code);
    assert.equal((await reload()).error, undefined);
  });

  test("a link among its files does not lead Core's writing elsewhere", async () => {
    const data = join(s.core.data.studioData, "nosy");
    await rm(join(data, ".build"), { recursive: true, force: true });
    await symlink(documents, join(data, ".build"));
    await reload();
    assert.equal(
      (await run(`ls -A ${documents} 2>&1`))?.includes("core-"),
      false,
    );
    assert.equal(
      (await readdir(documents)).some((name) => name.startsWith("core-")),
      false,
    );
  });

  test("what it asks for waits for a yes to exactly that", async () => {
    await manifest({
      folders: [{ path: "~/Documents", why: "your letters" }],
      network: ["localhost"],
      programs: ["painter"],
      asksAgents: true,
    });
    const waits = await reload();
    // What ran goes on as it was, within its old limits.
    assert.equal(waits.running, true);
    assert.match(waits.error ?? "", /runs as it was/);
    assert.deepEqual(waits.asks?.words, [
      "Read ~/Documents (your letters)",
      "Reach localhost",
      "Use painter, with what they keep",
      "Give work to your agents, who may do more",
    ]);
    assert.doesNotMatch(
      (await run(`cat ${documents}/letter.txt 2>&1`)) ?? "",
      /PRIVATE/,
    );
    assert.equal((await on("made up")).status, 409);
    // More is asked for than was shown.
    await manifest({ folders: [{ path: "~", write: true }] });
    await reload();
    assert.equal((await on(waits.asks?.mark)).status, 409);
    assert.equal((await on()).body.asks?.agreed, false);
  });

  test("agreed to, it has that and no more", async () => {
    await agreeTo({
      folders: [{ path: "~/Documents" }],
      network: ["localhost"],
      programs: ["painter"],
    });
    const said = await run(
      `cat ${documents}/letter.txt ${home}/.config/painter/key; echo x > ${documents}/x.txt; ls -A ${home}`,
    );
    assert.match(said ?? "", /PRIVATEPAINTER/);
    await assert.rejects(readFile(join(documents, "x.txt")));
    assert.match(
      (await run(
        `curl -s --noproxy "" -x "$HTTP_PROXY" ${site}; curl -sm5 http://example.org/`,
      )) ?? "",
      /OUTSIDE/,
    );
    const { problems } = (
      await s.request<StudioProblems>("GET", "/api/studios/nosy/problems")
    ).body;
    assert.match(
      problems.map((item) => item.message).join("\n"),
      /example\.org is out of reach/,
    );
    await agreeTo({ folders: [{ path: "~/Documents", write: true }] });
    await run(`echo x > ${documents}/x.txt`);
    assert.equal(await readFile(join(documents, "x.txt"), "utf8"), "x\n");
  });

  test("one that plays sound can do that and nothing else there", async () => {
    const sockets = 'ls -A "$XDG_RUNTIME_DIR"';
    assert.doesNotMatch((await run(sockets)) ?? "", /pulse|pipewire/);
    await manifest({ sound: true });
    const { asks } = await reload();
    assert.deepEqual(asks?.words, ["Play sound"]);
    await agreeTo({ sound: true });
    const said =
      (await run(`${sockets} "$XDG_RUNTIME_DIR/pulse"; echo IT RAN`)) ?? "";
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /^(bus|keyring|gnupg|dconf|pipewire.*)$/m);
    // The way there is Core's own, which lets no recording through (safety/fence/sound.test.ts).
    if (process.env.XDG_RUNTIME_DIR !== undefined)
      assert.match(said, /^native$/m);
  });

  test("recording is asked for by itself: a yes to playing is none to that", async () => {
    await agreeTo({ sound: true });
    await manifest({ sound: true, microphone: true });
    const { asks } = await reload();
    assert.deepEqual(asks, {
      words: [
        "Play sound",
        "Record sound: the microphone, and what plays here",
      ],
      mark: asks?.mark,
      agreed: false,
    });
    await agreeTo({ sound: true, microphone: true });
    assert.match((await run("echo IT RAN")) ?? "", /IT RAN/);
  });

  test("a yes to sound from before recording was asked for by itself still counts", () => {
    const asks = asksOf(
      { id: "a", name: "A", version: "1.0.0", api: 1, sound: true },
      {},
    );
    assert.equal(
      markOf(asks),
      "f434f1fef3ed4f9ce7ec031592addea06bfbae0829f2a511db3d491db648b5fa",
    );
  });

  test("a folder chosen in a setting: by the person at once, by an agent after a yes", async () => {
    const asks = {
      folders: [{ setting: "place", write: true }],
      settings: [{ key: "place", label: "Place", type: "text" }],
    };
    await agreeTo(asks);
    const { body } = await s.request<StudioInfo>(
      "PUT",
      "/api/studios/nosy/settings",
      { settings: { place: documents } },
    );
    assert.equal(body.asks?.agreed, true);
    assert.match((await run(`cat ${documents}/letter.txt`)) ?? "", /PRIVATE/);
    const { body: chat } = await s.request<{ id: number }>(
      "POST",
      "/api/conversations",
      {},
    );
    const { text } = await s.tool(chat.id, "studios", {
      action: "set",
      id: "nosy",
      setting: "place",
      value: '"~"',
    });
    assert.match(text, /Change ~ \(not agreed to yet/);
    assert.doesNotMatch((await run(`ls -A ${home}`)) ?? "", /^\.config$/m);
  });

  test("the whole home folder, if the person agrees, is that without Core's part", async () => {
    await agreeTo({ folders: [{ path: "~", write: true }] });
    assert.match((await run(`cat ${documents}/letter.txt`)) ?? "", /PRIVATE/);
    const said = await run(
      `cat ${s.core.home.token}; cat ${s.core.home.yeses}; ls -A ${s.core.home.sandboxes}`,
    );
    assert.match(said ?? "", /^studio-nosy$/m);
    assert.doesNotMatch(said ?? "", /^\{|^[\w-]{30,}$/m);
  });
});
