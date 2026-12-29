// `run_there` against an ssh server started here for the test, with its own keys, config and folder.
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import type {
  Computer,
  ComputerCheck,
  ConversationInfo,
  Project,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

const SSHD = "/usr/bin/sshd";
const skip =
  [SSHD, "/usr/bin/ssh-keygen", "/usr/bin/rsync"].every(existsSync) !== true;

let s: ScriptedCore;
let id: number;
let project: Project;
let box: Computer;
let base: string;
let folder: string;
let server: ChildProcess;
const PATH = process.env.PATH;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

beforeAll(async () => {
  if (skip) return;
  base = await mkdtemp(join(tmpdir(), "ws-there-"));
  const at = (name: string) => join(base, name);
  for (const name of ["host", "mine"])
    execFileSync("ssh-keygen", [
      "-q",
      "-t",
      "ed25519",
      "-N",
      "",
      "-f",
      at(name),
    ]);
  const port = await freePort();
  await writeFile(at("allowed"), await readFile(at("mine.pub")));
  await writeFile(
    at("known"),
    `[127.0.0.1]:${port} ${await readFile(at("host.pub"), "utf8")}`,
  );
  await writeFile(
    at("sshd"),
    `Port ${port}\nListenAddress 127.0.0.1\nHostKey ${at("host")}\nAuthorizedKeysFile ${at("allowed")}\nPidFile none\nUsePAM no\nStrictModes no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n`,
  );
  await writeFile(
    at("config"),
    `Host box\n  HostName 127.0.0.1\n  Port ${port}\n  User ${userInfo().username}\n  IdentityFile ${at("mine")}\n  IdentitiesOnly yes\n  UserKnownHostsFile ${at("known")}\n`,
  );
  // ssh reads its config from the account's home, whatever HOME says: this one names the test's.
  await mkdir(at("bin"));
  await writeFile(
    at("bin/ssh"),
    `#!/bin/sh\nexec /usr/bin/ssh -F ${at("config")} "$@"\n`,
  );
  await chmod(at("bin/ssh"), 0o755);
  process.env.PATH = `${at("bin")}:${PATH}`;
  server = spawn(SSHD, ["-D", "-e", "-f", at("sshd")], { stdio: "ignore" });
  s = await scriptedCore();
  folder = at("app");
  await mkdir(folder);
  execFileSync("git", ["-C", folder, "init", "-q"]);
  await writeFile(join(folder, ".gitignore"), "ignored\n");
  await writeFile(join(folder, "a.txt"), "one\n");
  await writeFile(join(folder, "it's b.txt"), "two\n");
  await writeFile(join(folder, "ignored"), "stays here\n");
  await writeFile(join(folder, ".env"), "KEY=stays here\n");
  project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "App",
      folders: [folder],
    })
  ).body;
  const { sections } = await s.workspace();
  id = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: sections.find((item) => item.projectId === project.id)?.id,
    })
  ).body.id;
});
afterAll(async () => {
  if (skip) return;
  process.env.PATH = PATH;
  await s?.close();
  server?.kill();
  await rm(base, { recursive: true, force: true });
});

const run = (command: string, more: object = {}) =>
  s.tool(id, "run_there", { computer: "Box", command, ...more });

/** The copy on the other side. */
const copy = async () => {
  const there = join(base, "there");
  const [name = ""] = await readdir(there);
  return join(there, name, "files");
};

const gone = (mark: string) =>
  until(
    async () => {
      for (const pid of await readdir("/proc")) {
        if (!/^\d+$/.test(pid)) continue;
        const line = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(
          () => "",
        );
        if (line.startsWith(`sleep\0${mark}`)) return undefined;
      }
      return true;
    },
    15_000,
    "its end",
  );

const runs = (mark: string) =>
  until(
    async () => {
      for (const pid of await readdir("/proc"))
        if (
          (
            await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")
          ).startsWith(`sleep\0${mark}`)
        )
          return true;
      return undefined;
    },
    15_000,
    "its start",
  );

test("a computer is added switched off, and checked", { skip }, async () => {
  assert.equal(
    (await s.request("POST", "/api/computers", { name: "Bad", address: "-oX" }))
      .status,
    400,
  );
  box = (
    await s.request<Computer>("POST", "/api/computers", {
      name: "Box",
      address: "box",
      folder: join(base, "there"),
    })
  ).body;
  assert.equal(box.on, false);
  assert.match(box.to, /@127\.0\.0\.1:\d+$/);
  const check = await s.request<ComputerCheck>(
    "POST",
    `/api/computers/${box.id}/check`,
  );
  assert.deepEqual(
    [check.body.ok, /processors$/.test(check.body.says)],
    [true, true],
    check.body.says,
  );
  await s.request("PATCH", `/api/computers/${box.id}`, { on: true });
});

test("without the project's setting a card asks, each time", {
  skip,
}, async () => {
  const answer = async (value: boolean) => {
    const waiting = run("echo ran");
    const card = await until(async () =>
      (await s.workspace()).questions?.find(
        (item) => item.conversationId === id && item.resolution === undefined,
      ),
    );
    assert.match(card.question.title, /Run this on Box\?/);
    assert.match(card.question.message ?? "", /echo ran[\s\S]*127\.0\.0\.1/);
    await s.request("POST", `/api/conversations/${id}/answer`, {
      callId: card.callId,
      answer: { outcome: "answered", value },
    });
    return waiting;
  };
  assert.equal((await answer(false)).isError, true);
  assert.deepEqual(await readdir(join(base, "there")), []);
  const said = await answer(true);
  assert.equal(said.isError, false, said.text);
  assert.match(said.text, /^ran$/m);
});

test("files go there, the command runs, and what was named comes back", {
  skip,
}, async () => {
  await s.request("PATCH", `/api/projects/${project.id}`, {
    computer: box.id,
  });
  const said = await run(
    'cat a.txt "it\'s b.txt"; ls -A; mkdir -p out; echo made > out/x; echo built > cache; echo "left: $WORKSTATION_HOME"; exit 3',
    { bring: ["out"] },
  );
  assert.equal(said.isError, true);
  assert.match(said.text, /one\ntwo\n/);
  assert.match(said.text, /code 3/);
  assert.doesNotMatch(said.text, /^(ignored|\.env|\.git)$/m);
  assert.match(said.text, /without \.env/);
  assert.equal(await readFile(join(folder, "out/x"), "utf8"), "made\n");
  assert.equal(existsSync(join(folder, "cache")), false);
});

test("what was built there stays, and what is gone here goes there", {
  skip,
}, async () => {
  await rm(join(folder, "a.txt"));
  await writeFile(join(folder, "c.txt"), "three\n");
  const said = await run("ls");
  assert.equal(said.isError, false, said.text);
  assert.match(said.text, /^cache$/m);
  assert.match(said.text, /^c\.txt$/m);
  assert.doesNotMatch(said.text, /^a\.txt$/m);
});

test("what was changed here meanwhile is not written over", {
  skip,
}, async () => {
  await mkdir(join(folder, "src"));
  for (const name of ["a [1].txt", "b.txt"])
    await writeFile(join(folder, "src", name), "first\n");
  const running = run(
    'sleep 3; for f in src/*; do echo there > "$f"; done; echo new > src/c.txt',
    { bring: ["src"] },
  );
  await until(async () => existsSync(join(await copy(), "src/b.txt")));
  await writeFile(join(folder, "src/a [1].txt"), "mine\n");
  const said = await running;
  assert.match(said.text, /Left alone.*src\/a \[1\]\.txt/);
  const now = (name: string) => readFile(join(folder, "src", name), "utf8");
  assert.deepEqual(
    [await now("a [1].txt"), await now("b.txt"), await now("c.txt")],
    ["mine\n", "there\n", "new\n"],
  );
});

test("nothing is removed there through a folder that is a link now", {
  skip,
}, async () => {
  const other = join(base, "other");
  await mkdir(other);
  await writeFile(join(other, "b.txt"), "theirs");
  await run(`rm -r src && ln -s ${other} src`);
  await rm(join(folder, "src"), { recursive: true });
  await run("true");
  assert.equal(await readFile(join(other, "b.txt"), "utf8"), "theirs");
});

test("no secret or key goes along, and nothing outside the folder is brought", {
  skip,
}, async () => {
  await s.request("PUT", "/api/secrets/TOKEN_X", { value: "hush-hush-1" });
  const said = await run("env");
  assert.doesNotMatch(said.text, /TOKEN_X|SSH_AUTH_SOCK|THERE_CLEAN/);
  for (const path of ["../x", "/etc/passwd", ".git/config", "~/x"])
    assert.match((await run("true", { bring: [path] })).text, /not a path/);
});

test("a time limit, Stop and what left its group all end there", {
  skip,
}, async () => {
  const limited = await run("setsid sleep 61801 & sleep 61802", { timeout: 6 });
  assert.match(limited.text, /timed out/);
  await gone("61801");
  await gone("61802");
  const started = await run("sleep 61803", { background: true });
  const command = Number(/command (\d+)/.exec(started.text)?.[1]);
  await runs("61803");
  const list = await s.tool(id, "commands", { action: "list" });
  assert.match(list.text, /On Box: sleep 61803/);
  await s.tool(id, "commands", { action: "stop", id: command });
  await gone("61803");
  assert.equal(existsSync(await copy()), true);
});

test("an address that leads elsewhere, or a limited network, runs nothing", {
  skip,
}, async () => {
  const config = join(base, "config");
  const before = await readFile(config, "utf8");
  await writeFile(config, before.replace("127.0.0.1", "127.0.0.2"));
  assert.match((await run("true")).text, /now leads to/);
  await writeFile(config, before);
  const limit = (change: object) =>
    s.request("PATCH", `/api/projects/${project.id}`, change);
  await limit({ sandbox: true, network: ["example.com"] });
  assert.match((await run("true")).text, /off or limited/);
  await limit({ sandbox: false, network: null });
  await s.request("PATCH", `/api/computers/${box.id}`, { on: false });
  assert.match((await run("true")).text, /not available/);
});
