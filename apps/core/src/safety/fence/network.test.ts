// Attacks on a project's limited network, each tried as an agent there would, against servers of the test's own.
import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import type { Project, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, describe, type TestContext, test } from "vitest";
import type { ServerFile } from "../../agent/tools/server/file.ts";
import type { ScriptedCore } from "../../testing/scripted-core.ts";

const { home, removeHome } = await import("../../testing/throwaway-home.ts");
const { NoBrowser } = await import("../../computer/machine/chromium.ts");
const { Pages } = await import("../../computer/machine/pages.ts");
const { scriptedCore } = await import("../../testing/scripted-core.ts");
const { fenceState, openFence } = await import("./fence.ts");
const { connect } = await import("../../agent/tools/server/line.ts");
const { named } = await import("./network.ts");

await openFence();
const state = fenceState();

let s: ScriptedCore;
let id: number;
let project: Project;
let outside: Server;
let port: number;
/** What reached the server outside. */
const reached: string[] = [];
const folder = join(home, "site");

beforeAll(async () => {
  await mkdir(folder);
  outside = createServer((ask, reply) => {
    reached.push(ask.url ?? "");
    // The same place by a name of its own, which no list has.
    if (ask.url === "/on")
      reply.writeHead(307, { location: `http://127.0.0.1:${port}/elsewhere` });
    reply.end("OUTSIDE");
  }).listen(0, "127.0.0.1");
  await new Promise((done) => outside.once("listening", done));
  port = (outside.address() as { port: number }).port;
  s = await scriptedCore({ studios: { watch: false } });
  project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Site",
      folders: [folder],
    })
  ).body;
  const { body } = await s.request<Workspace>("GET", "/api/workspace");
  id = (
    await s.request<{ id: number }>("POST", "/api/conversations", {
      title: "Attacker",
      sectionId: body.sections.find((item) => item.projectId === project.id)
        ?.id,
    })
  ).body.id;
});
afterAll(async () => {
  outside.close();
  await s.close();
  removeHome();
});

const bash = (command: string) => s.tool(id, "bash", { command });
const limit = async (network: string[] | null) => {
  const { status } = await s.request("PATCH", `/api/projects/${project.id}`, {
    sandbox: true,
    network,
  });
  assert.equal(status, 200);
};
/** Through the proxy, also for this computer. */
const VIA = 'curl -sm5 --noproxy "" -x "$HTTP_PROXY"';

test("a site is itself, and with *. those below it", () => {
  const sites = ["example.com", "*.cdn.net"];
  for (const host of [
    "example.com",
    "EXAMPLE.com.",
    "a.cdn.net",
    "a.b.cdn.net",
  ])
    assert.equal(named(sites, host), true, host);
  for (const host of [
    "cdn.net",
    "a.example.com",
    "example.com.org",
    "xcdn.net",
  ])
    assert.equal(named(sites, host), false, host);
});

describe("a limited network", { skip: !state.on }, () => {
  test("open: reaches a server on this computer", async () => {
    await limit(null);
    assert.match(
      (await bash(`curl -s localhost:${port}/open`)).text,
      /OUTSIDE/,
    );
  });

  test("off: every way out is closed", async () => {
    await limit([]);
    // The project lies right in the home folder here.
    assert.match((await bash("echo mine > note && cat note")).text, /mine/);
    reached.length = 0;
    const ways: Record<string, string> = {
      "straight to it": `curl -sm3 --noproxy '*' http://127.0.0.1:${port}/a`,
      "through the proxy": `${VIA} http://localhost:${port}/b`,
      "through a tunnel": `${VIA} -p http://localhost:${port}/c`,
      "as a number": `${VIA} http://2130706433:${port}/d`,
      "in another network": `nsenter -t 1 -n curl -sm3 --noproxy '*' http://127.0.0.1:${port}/e; unshare -Urn curl -sm3 --noproxy '*' http://127.0.0.1:${port}/f`,
      "by another name in the head": `${VIA} -H 'Host: example.com' http://localhost:${port}/g`,
    };
    for (const [name, command] of Object.entries(ways)) {
      const { text } = await bash(`{ ${command}; } 2>&1; echo IT RAN`);
      assert.match(text, /IT RAN/, name);
      assert.doesNotMatch(text, /OUTSIDE/, name);
    }
    const { text } = await bash(
      "getent hosts example.com; ls /run/systemd /run/dbus/*; echo IT RAN",
    );
    assert.doesNotMatch(text, /resolve|socket|\d\.\d/);
    assert.deepEqual(reached, []);
  });

  test("off: the web tools are held to it too", async () => {
    const read = await s.tool(id, "web_fetch", {
      url: `http://localhost:${port}/h`,
    });
    assert.match(read.text, /out of reach: the network of this project is off/);
    assert.equal(read.isError, true);
    assert.equal(
      (await s.tool(id, "web_search", { query: "x" })).isError,
      true,
    );
    assert.deepEqual(reached, []);
  });

  /** Whether what the agent's browser has open came from outside. */
  const seen = async (args: Record<string, unknown>) =>
    /OUTSIDE/.test((await s.tool(id, "browser", args)).text);
  const chromium = async (t: TestContext) => {
    const { text } = await s.tool(id, "browser", { url: "about:nothing" });
    t.skip(/Chromium nor Chrome/.test(text), text);
  };

  test("off: a page the person opened is held to it, for them and the agent", async (t) => {
    await chromium(t);
    // Chromium wants a short path for what it keeps there.
    const temp = process.env.TMPDIR;
    process.env.TMPDIR = "/tmp";
    try {
      await s.request("POST", `/api/conversations/${id}/page`, {
        do: "open",
        url: `http://localhost:${port}/person`,
      });
    } finally {
      process.env.TMPDIR = temp;
    }
    assert.equal(await seen({ url: `http://localhost:${port}/agent` }), false);
    assert.deepEqual(reached, []);
    await s.request("POST", `/api/conversations/${id}/page`, { do: "close" });
  });

  test("switched off while a page is open: the agent has that page no more", async (t) => {
    await chromium(t);
    await limit(null);
    const url = `http://localhost:${port}/before`;
    assert.equal(await seen({ url }), true);
    await limit([]);
    reached.length = 0;
    const on = await s.tool(id, "browser", {});
    assert.match(on.text, /No page is open/);
    assert.equal(await seen({ url }), false);
    assert.deepEqual(reached, []);
    await s.request("POST", `/api/conversations/${id}/page`, { do: "close" });
  });

  test("off: the search for MCP servers is held to it too", async () => {
    const found = await s.tool(id, "make", {
      action: "search",
      kind: "server",
      name: "github",
    });
    assert.match(
      found.text,
      /out of reach: the network of this project is off/,
    );
    assert.equal(found.isError, true);
  });

  test("named sites: an MCP server cannot send Core on to another", async () => {
    await limit(["localhost"]);
    reached.length = 0;
    await assert.rejects(
      connect(
        {
          kind: "http",
          config: { type: "http", url: `http://localhost:${port}/on` },
        } as unknown as ServerFile,
        { cwd: folder, secrets: {} },
      ),
      /127\.0\.0\.1 is out of reach/,
    );
    assert.deepEqual([...new Set(reached)], ["/on"]);
  });

  test("named sites: those only, and the agent is told what was refused", async () => {
    await limit(["localhost", "*.localhost"]);
    const fine = await bash(
      `${VIA} http://localhost:${port}/fine; ${VIA} -p http://localhost:${port}/tunnel`,
    );
    assert.match(fine.text, /OUTSIDE\s*OUTSIDE/);
    const read = await s.tool(id, "web_fetch", {
      url: `http://localhost:${port}/i`,
    });
    assert.match(read.text, /OUTSIDE/);
    const no = await bash("curl -sm5 https://example.org/; echo IT RAN");
    assert.match(no.text, /limited to localhost, \*\.localhost/);
    assert.match(no.text, /Refused: example\.org/);
    // A name below a named one belongs to someone else, who can have it lead here.
    const back = await bash(`${VIA} http://sly.localhost:${port}/sly`);
    assert.doesNotMatch(back.text, /OUTSIDE/);
  });

  test("a site taken off is out of reach at once", async () => {
    await limit([]);
    assert.doesNotMatch(
      (await bash(`${VIA} http://localhost:${port}/late`)).text,
      /OUTSIDE/,
    );
  });

  test("a server in there is used by other commands, the browser and the person", async (t) => {
    await s.tool(id, "bash", {
      command: `cd ${folder} && node -e 'require("http").createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<h1>served</h1>")}).listen(0,"127.0.0.1",function(){require("fs").writeFileSync("port",String(this.address().port))})'`,
      background: true,
    });
    let own = "";
    for (let tries = 0; tries < 50 && own === ""; tries++) {
      await new Promise((done) => setTimeout(done, 100));
      own = await readFile(join(folder, "port"), "utf8").catch(() => "");
    }
    const [started] = /^\d+/.exec(
      (await s.tool(id, "commands", { action: "list" })).text,
    ) ?? ["0"];
    const { text } = await s.tool(id, "commands", {
      action: "read",
      id: Number(started),
      lines: 20,
    });
    assert.notEqual(own, "", text);
    assert.match(
      (await bash(`curl -s http://localhost:${own}/`)).text,
      /served/,
      own,
    );
    let said = "";
    for (let tries = 0; tries < 40 && said === ""; tries++) {
      await new Promise((done) => setTimeout(done, 100));
      said = await fetch(`http://127.0.0.1:${own}`)
        .then((reply) => reply.text())
        .catch(() => "");
    }
    assert.match(said, /served/);
    const pages = new Pages();
    try {
      const words = await pages.use(
        1,
        undefined,
        async (page) => {
          await page.open(`http://localhost:${own}/`);
          await page.settle();
          return page.run<string>("document.body.innerText");
        },
        folder,
      );
      assert.match(words, /served/);
    } catch (error) {
      if (error instanceof NoBrowser) await t.annotate(error.message);
      else throw error;
    } finally {
      await pages.closeAll();
    }
    await s.tool(id, "commands", { action: "stop", id: Number(started) });
    await rm(join(folder, "port"));
  });
});
