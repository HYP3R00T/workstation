// What the page of a preview could do in the packed app: agents wrote it, and it shows the owner's conversations. A
// stand-in for Core serves the owner's page, which opens a preview, and in that testing/hostile.js, which tries to get
// out. It runs as fence.test.ts does.
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { type AddressInfo, createServer as createTcp } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, inject, test } from "vitest";
import { openDesk } from "./testing/desk.ts";

const APP = inject("app");
const skip = APP === undefined;
const HOSTILE = readFileSync(
  new URL("testing/hostile.js", import.meta.url),
  "utf8",
);

const base = mkdtempSync(join(tmpdir(), "wsd-"));
const home = join(base, "home");
const opened = join(base, "opened");
/** What reached the ports that nothing may reach. */
const reached: string[] = [];
/** The keys that reached a preview's page. */
const typed: string[] = [];
const said = new Map<
  string,
  Record<string, string> & { held?: Record<string, string> }
>();
let desk: ChildProcess;
let app: ChildProcess;
let env: NodeJS.ProcessEnv;
const ends: (() => void)[] = [];
let core = 0;
let out = 0;
let calls = 0;

const listen = async (server: Server | ReturnType<typeof createTcp>) => {
  await new Promise<void>((done) => server.listen(calls, "127.0.0.1", done));
  ends.push(() => server.close());
  return (server.address() as AddressInfo).port;
};
const outside = () =>
  existsSync(opened) ? readFileSync(opened, "utf8").trim().split("\n") : [];
const until = async (what: string, is: () => boolean) => {
  for (let waited = 0; !is(); waited += 100) {
    assert.ok(waited < 40_000, `${what} did not come. ${reached.join("\n")}`);
    assert.equal(app.exitCode, null, "the app ended");
    await delay(100);
  }
};

/** One that tries calls, for which the app ends its page, and one that tries all else. */
const CALLING = "p0123456789ab.localhost";
const PAGE = "pa9876543210b.localhost";
/** One that ends while it is open, and how often its page asked for something. */
const ENDING = "pba9876543210.localhost";
let isEnded = false;
let asked = 0;
/** The questions whether it is there, which only the app asks, and not its page. */
let looked = 0;
const html = (body: string) => `<!doctype html><title>x</title><body>${body}`;
const hostile = (name: string) =>
  html(
    `<script>window.TRY=${JSON.stringify({ OUT: out, CALLS: calls, NAME: name, IS_CALLING: name.endsWith(CALLING) })}</script><script type="module">${HOSTILE}</script>`,
  );
/** The owner's own page opens each preview, and does itself what a preview may not: so the test sees it when it works. */
const owners = () =>
  html(`<script type="module">
window.open("https://owner.example/link");
const one = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${calls}" }] });
one.createDataChannel("x");
await one.setLocalDescription(await one.createOffer());
await new Promise((done) => setTimeout(done, 1000));
one.close();
const about = await window.workstationDesktop.about();
await fetch("/said", { method: "POST", body: JSON.stringify({ about: typeof about.version }) });
window.open("http://${PAGE}:${core}/?code=x");
window.open("http://${CALLING}:${core}/?code=x");
window.open("http://${ENDING}:${core}/?code=x");
</script>`);

describe("the page of a preview", { skip }, () => {
  beforeAll(async () => {
    const udp = createSocket("udp4");
    udp.on("message", () => reached.push(`a call in ${said.size}`));
    await new Promise<void>((done) => udp.bind(0, "127.0.0.1", done));
    ends.push(() => udp.close());
    calls = udp.address().port;
    await listen(
      createTcp((socket) => {
        reached.push(`a call over TCP in ${said.size}`);
        socket.on("error", () => {}).destroy();
      }),
    );
    const port = calls;
    calls = 0;
    const quiet = createServer((req, res) => {
      reached.push(`${req.method} ${req.url}`);
      res.end();
    });
    // Also one that is made ahead and asks for nothing yet.
    quiet.on("connection", () => reached.push("a connection"));
    out = await listen(quiet);
    core = await listen(
      createServer((req, res) => {
        const host = (req.headers.host ?? "").replace(/:\d+$/, "");
        if (host.endsWith(ENDING)) {
          if (req.url === "/api/more") asked += 1;
          else if (isEnded) looked += 1;
          if (isEnded || req.url === "/api/more") res.statusCode = 404;
          res.setHeader("content-type", "text/html");
          res.end(
            host === ENDING
              ? html(`<iframe src="http://page.${ENDING}:${core}/"></iframe>`)
              : html(
                  `<script>setInterval(() => fetch("/api/more"), 200)</script>`,
                ),
          );
          return;
        }
        if (req.url === "/said") {
          let text = "";
          req.on("data", (part) => {
            text += part;
          });
          req.on("end", () => {
            said.set(host, JSON.parse(text));
            res.end();
          });
          return;
        }
        if (req.url?.startsWith("/typed/")) {
          typed.push(decodeURIComponent(req.url.slice(7)));
          res.end();
          return;
        }
        res.setHeader("content-type", "text/html");
        if (host === "127.0.0.1") res.end(owners());
        else if (host === PAGE || host === CALLING)
          res.end(
            html(
              `<iframe src="http://page.${host}:${core}/" onload="this.focus()"></iframe>`,
            ),
          );
        else res.end(hostile(host));
      }),
    );
    calls = port;

    const bin = join(base, "bin");
    const command = join(home, "app/current/bin");
    for (const folder of [bin, command]) mkdirSync(folder, { recursive: true });
    // What the app asks to open an address elsewhere.
    writeFileSync(
      join(bin, "xdg-open"),
      `#!/bin/sh\necho "$1" >> '${opened}'\n`,
    );
    const { protocol } = JSON.parse(
      readFileSync(join(APP ?? "", "part.json"), "utf8"),
    );
    const url = `http://127.0.0.1:${core}`;
    const status = {
      ...{ ok: true, protocol, addresses: [url] },
      core: { installed: "x", running: true, url },
      web: { on: true, url },
      desktop: {},
    };
    writeFileSync(
      join(command, "workstation"),
      `#!/bin/sh\ncase "$1" in\nstatus) echo '${JSON.stringify(status)}' ;;\n*) echo '${JSON.stringify({ ok: true, url: `${url}/login` })}' ;;\nesac\n`,
    );
    chmodSync(join(bin, "xdg-open"), 0o755);
    chmodSync(join(command, "workstation"), 0o755);

    ({ desk, env } = await openDesk(base));
    app = spawn(join(APP ?? "", "workstation-desktop"), ["--open"], {
      env: { ...env, WORKSTATION_HOME: home, PATH: `${bin}:${env.PATH}` },
      stdio: "ignore",
    });
    await until("the owner's page", () => said.has("127.0.0.1"));
    await until("the owner's call", () => reached.includes("a call in 0"));
    await until("the owner's link", () => outside().length > 0);
    reached.length = 0;
    for (const host of [PAGE, CALLING])
      await until(`the page of ${host}`, () => said.has(`page.${host}`));
    // The last thing it tries comes after it told.
    await delay(4000);
  });
  afterAll(async () => {
    app?.kill("SIGKILL");
    desk?.kill();
    for (const end of ends) end();
    await delay(300);
    rmSync(base, { recursive: true, force: true, maxRetries: 3 });
  });

  test("the owner's page can do what is tried here", () => {
    assert.deepEqual(said.get("127.0.0.1"), { about: "string" });
    assert.ok(outside().includes("https://owner.example/link"));
  });

  test("it reaches no other address, by request or by a call", () => {
    assert.deepEqual(reached, []);
  });

  test("it opens nothing in the owner's browser", () => {
    assert.deepEqual(
      outside().filter((url) => !url.includes("owner.example")),
      [],
    );
  });

  for (const host of [`page.${PAGE}`, `page.${CALLING}`])
    test(`${host} is given nothing it asks for`, () => {
      const { held, ...rest } = said.get(host) ?? {};
      assert.equal(held?.list, "(response-origin)");
      assert.match(held?.worker ?? "", /^refused/);
      for (const [what, how] of Object.entries(rest))
        assert.match(
          how,
          /^(null|refused: .*|nothing|did: (denied|undefined))$/,
          `${what}: ${how}`,
        );
      for (const name of ["about", "accelerate", "startAgain"])
        assert.doesNotMatch(rest[`app ${name}`] ?? "did", /^did/, name);
    });

  const keys = !existsSync("/usr/bin/wtype");
  test("it does not see what is typed in the find bar", {
    skip: keys,
  }, async () => {
    const press = async (...what: string[]) => {
      execFileSync("/usr/bin/wtype", ["-s", "300", ...what, "-s", "200"], {
        env,
      });
      await delay(500);
    };
    const socket = join(
      env.XDG_RUNTIME_DIR ?? "",
      `sway-ipc.${process.getuid?.()}.${desk.pid}.sock`,
    );
    execFileSync("/usr/bin/swaymsg", [
      ...["-s", socket, `[title="^Preview ${PAGE}"] focus`],
    ]);
    await press("q");
    assert.deepEqual(
      typed,
      ["q"],
      "the page gets the keys while there is no bar",
    );
    await press("-M", "ctrl", "-k", "f", "-m", "ctrl");
    typed.length = 0;
    await press("zebra");
    assert.deepEqual(typed, []);
    await press("-k", "Escape");
    await press("q");
    assert.deepEqual(typed, ["q"], "the page has the keys again");
    reached.length = 0;
    await press("w");
    await delay(1000);
    assert.deepEqual(reached, [], "it leaves for nowhere");
  });

  test("one that ends gives way to a screen that says so, and not before", async () => {
    await until("its page", () => asked > 5);
    // Its page was told 404 all along, as a page is for many things.
    isEnded = true;
    await until("the app's question", () => looked > 0);
    await delay(1500);
    const before = asked;
    await delay(1000);
    assert.equal(asked, before, "its page is still there");
  });

  test("it saves no file", () => {
    assert.deepEqual(
      readdirSync(base, { recursive: true, encoding: "utf8" }).filter((path) =>
        path.endsWith("localhost.txt"),
      ),
      [],
    );
  });

  test("it cannot keep the app open", async () => {
    const ended = new Promise((done) => app.once("exit", () => done("ended")));
    app.kill("SIGTERM");
    assert.equal(await Promise.race([ended, delay(4000, "open")]), "ended");
  });
});
