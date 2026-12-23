// The login service: its file, and that the switch writes and removes it. systemd itself is never asked here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LoginStart, unitText } from "./login-start.ts";

test("the unit file says what to run and how to stop it", async () => {
  const text = unitText({
    repo: "/home/a b/100%",
    node: '/opt/no"de/bin/node',
    path: "/usr/bin:/home/a b/bin",
  });
  assert.match(text, /^WorkingDirectory=\/home\/a b\/100%%$/m);
  assert.match(
    text,
    /^ExecStart="\/opt\/no\\"de\/bin\/node" apps\/core\/src\/main\.ts --page$/m,
  );
  assert.match(text, /^Environment="PATH=\/usr\/bin:\/home\/a b\/bin"$/m);
  for (const line of [
    "Restart=on-failure",
    "KillMode=process",
    "OOMPolicy=continue",
    "WantedBy=default.target",
  ])
    assert.ok(text.split("\n").includes(line), line);
});

test("switched on and off, and kept up to date", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "workstation-login-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const units = join(base, "units");
  const asked: string[] = [];
  let fails = false;
  const make = (node: string, path = "/usr/bin") =>
    new LoginStart({
      repo: base,
      node,
      path,
      units,
      systemctl: async (args) => {
        asked.push(args.join(" "));
        if (fails) throw new Error("no systemd here");
      },
    });
  const start = make("/usr/bin/node");
  assert.deepEqual(start.state(), { available: true, on: false });
  await assert.rejects(start.set(true), /Set up the live copy first/);
  await mkdir(join(base, "apps/web/dist"), { recursive: true });
  await writeFile(join(base, "apps/web/dist/index.html"), "");
  fails = true;
  await assert.rejects(start.set(true), /no systemd here/);
  assert.equal(start.state().on, false);
  fails = false;
  asked.length = 0;
  assert.equal((await start.set(true)).on, true);
  assert.deepEqual(asked, ["daemon-reload", "enable workstation.service"]);

  // Another Node, and a Core with a shorter PATH: the first is taken over, the second is not.
  const newer = make("/opt/$&/node", "/bin");
  await newer.refresh();
  const text = await readFile(join(units, "workstation.service"), "utf8");
  assert.match(text, /^ExecStart="\/opt\/\$&\/node"/m);
  assert.match(text, /PATH=\/usr\/bin"/);
  asked.length = 0;
  await newer.refresh();
  assert.deepEqual(asked, []);

  assert.equal((await newer.set(false)).on, false);
  assert.deepEqual(asked, ["disable workstation.service", "daemon-reload"]);
  assert.deepEqual(await readdir(units), []);
  await newer.refresh();
  assert.deepEqual(await readdir(units), []);
});

test("a Core that is not the owner's own has no service", async () => {
  const none = new LoginStart({
    repo: "/",
    node: "node",
    path: "",
    units: undefined,
    systemctl: () => Promise.reject(new Error("asked")),
  });
  assert.deepEqual(none.state(), { available: false, on: false });
  await assert.rejects(none.set(true), /Only your own Workstation/);
  await none.refresh();
});

test("systemd reads the file without complaint", async (t) => {
  try {
    execFileSync("systemd-analyze", ["--version"], { stdio: "ignore" });
  } catch {
    return t.skip("no systemd-analyze");
  }
  const base = await mkdtemp(join(tmpdir(), "workstation login-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const file = join(base, "workstation.service");
  await writeFile(
    file,
    unitText({ repo: base, node: process.execPath, path: "/usr/bin:/a b" }),
  );
  // Only reads the file: nothing is installed or started.
  execFileSync("systemd-analyze", ["--user", "verify", file], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
});
