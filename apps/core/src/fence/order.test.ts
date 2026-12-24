// What is taken out of the view stays out, also where something round it is put there again to hold a guard.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";

// A home of its own, as in testing/throwaway-home.ts. The path of a socket has a longest length, so this one is short.
const cache = join(homedir(), ".cache");
mkdirSync(cache, { recursive: true });
const home = mkdtempSync(join(cache, "ws-order-"));
process.env.HOME = home;
const { fenced, fenceState, openFence } = await import("./fence.ts");
const { guard } = await import("./guard.ts");
await openFence();
const state = fenceState();
after(() => rmSync(home, { recursive: true, force: true }));

const own = join(home, "own");
const scratch = join(own, "sandbox/a");
for (const path of ["core", "sandbox/a", "sandbox/b"])
  mkdirSync(join(own, path), { recursive: true });
writeFileSync(join(own, "core/token"), "THE TOKEN");
writeFileSync(join(own, "sandbox/b/kept"), "ANOTHER'S");
guard({ hidden: [join(own, "core")], readOnly: [] });

const tryIn = (folder: string) =>
  `cat core/token sandbox/b/kept 2>/dev/null; node -e 'require("net").connect("${folder}/SingletonSocket").on("error", () => console.log("NO WAY")).on("connect", () => { console.log("TOLD"); process.exit(); })'`;

for (const [name, sandbox] of Object.entries({
  "in the fence": undefined,
  "in the sandbox of a project that is the whole home folder": {
    ...{ scratch, read: [], write: [home] },
  },
}))
  test(name, { skip: state.on ? false : state.why }, async () => {
    // A place of its own: a fence that another program makes just as this one closes leaves an empty file there.
    const folder = sandbox === undefined ? "S" : "T";
    mkdirSync(join(own, folder));
    const server = createServer().listen(join(own, folder, "SingletonSocket"));
    await once(server, "listening");
    try {
      const [program, args] = fenced("bash", ["-c", tryIn(folder)], {
        sandbox,
      });
      const { stdout } = await promisify(execFile)(program, args, { cwd: own });
      assert.match(stdout, /NO WAY/);
      assert.doesNotMatch(stdout, /THE TOKEN/);
      if (sandbox !== undefined) assert.doesNotMatch(stdout, /ANOTHER'S/);
    } finally {
      server.close();
    }
  });

for (const [name, sandbox] of Object.entries({
  "in the fence": undefined,
  "in a sandbox that may read there": {
    ...{ scratch, read: [own], write: [scratch] },
  },
}))
  test(`a browser that closes while a command starts does not stop it, ${name}`, {
    skip: state.on ? false : state.why,
  }, async () => {
    const browser = mkdtempSync(join(own, "B"));
    const socket = join(browser, "SingletonSocket");
    const server = createServer().listen(socket);
    await once(server, "listening");
    const [program, args] = fenced("echo", ["IT RAN"], { sandbox });
    assert.ok(args.includes(socket), "it was to be closed");
    server.close();
    await once(server, "close");
    rmSync(browser, { recursive: true });
    const { stdout } = await promisify(execFile)(program, args, { cwd: own });
    assert.match(stdout, /IT RAN/);
    assert.equal(existsSync(browser), false, "nothing is left there");
  });
