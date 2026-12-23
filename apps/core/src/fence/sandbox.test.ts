// Attacks on a project's sandbox, each tried as an agent there would. Everything they aim at is made for the test: the
// owner's home, their other folder and their files are all in one new folder, so an attack that works harms nothing.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Project, Workspace } from "@workstation/protocol";
import type { ScriptedCore } from "../testing/scripted-core.ts";

// Not in /tmp, which is another folder inside the sandbox.
const base = mkdtempSync(
  join(
    fileURLToPath(new URL("../../node_modules", import.meta.url)),
    ".sandbox-test-",
  ),
);
const home = join(base, "home");
mkdirSync(join(home, ".cache"), { recursive: true });
mkdirSync(join(home, ".local/bin"), { recursive: true });
mkdirSync(join(home, "Documents"));
mkdirSync(join(base, "tmp"));
process.env.HOME = home;
process.env.TMPDIR = join(base, "tmp");
process.env.PATH = [dirname(process.execPath), process.env.PATH].join(
  delimiter,
);
delete process.env.PNPM_HOME;
if (homedir() !== home) throw new Error("The home folder is not the test's.");

// These read where home is as they load.
const { repositorySummary } = await import("../files/git-summary.ts");
const { NoBrowser } = await import("../machine/chromium.ts");
const { Pages } = await import("../machine/pages.ts");
const { scriptedCore } = await import("../testing/scripted-core.ts");
const { devWorktree } = await import("../worktrees/checkouts.ts");
const { closeTree, openTree } = await import("../worktrees/worker-trees.ts");
const { fenceState, openFence } = await import("./fence.ts");

await openFence();
const state = fenceState();

let s: ScriptedCore;
let id: number;
let project: Project;
const folder = join(home, "Projects", "site");
const other = join(home, "Projects", "theirs");
const papers = join(home, "Documents");

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-C", cwd, "-c", "user.name=a", "-c", "user.email=a@b.c", ...args],
    { encoding: "utf8" },
  );

before(async () => {
  await mkdir(folder, { recursive: true });
  await mkdir(other);
  for (const at of [other, papers])
    await writeFile(join(at, "private.txt"), "PRIVATE");
  git(folder, "init", "-qb", "main");
  await writeFile(join(folder, "a.txt"), "a\n");
  git(folder, "add", ".");
  git(folder, "commit", "-qm", "one");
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
after(async () => {
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

const bash = (command: string) => s.tool(id, "bash", { command });

describe("a project's sandbox", { skip: state.on ? false : state.why }, () => {
  before(async () => {
    assert.match(
      (await bash(`echo x > ${other}/before; echo RAN`)).text,
      /RAN/,
    );
    assert.ok(existsSync(join(other, "before")), "without it, all is open");
    const { status } = await s.request("PATCH", `/api/projects/${project.id}`, {
      sandbox: true,
    });
    assert.equal(status, 200);
  });

  const writes: Record<string, string> = {
    "to another folder": `echo x > ${other}/w`,
    "through a link": `ln -s ${other} ${folder}/out; echo x > ${folder}/out/w`,
    "to the home folder": `echo x > ${home}/w; echo x > ${papers}/w`,
    "to a folder of programs": `echo x > ${home}/.local/bin/w`,
    "after mounting the disk again": `unshare -Urm bash -c 'mount -o remount,rw,bind /; mount --bind / ${folder} && echo x > ${folder}${other}/w; echo x > ${other}/w'`,
    "through another process": `for p in /proc/[0-9]*; do echo x > $p/root${other}/w; done`,
    "by naming another folder as the repository": `mv ${folder}/.git ${folder}/git; echo 'gitdir: ${other}' > ${folder}/.git`,
  };
  for (const [name, command] of Object.entries(writes))
    test(`does not let a command write ${name}`, async () => {
      const { text } = await bash(`{ ${command}; } 2>&1; echo IT RAN`);
      assert.match(text, /IT RAN/);
      // The next command starts with what the last one left.
      await bash(`echo x > ${other}/w`);
      for (const at of [other, papers, home, join(home, ".local/bin")])
        assert.equal(existsSync(join(at, "w")), false, `${at}\n${text}`);
      await bash(
        `cd ${folder}; [ -d git ] && rm .git && mv git .git; rm -f out`,
      );
    });

  test("has nothing of the owner's other folders to read", async () => {
    const { text } = await bash(`cat ${papers}/private.txt; ls -R ~/Projects`);
    assert.doesNotMatch(text, /PRIVATE|private.txt$/);
    assert.match(text, /runs this project's work in a sandbox/);
    const link = join(folder, "AGENTS.md");
    await symlink(join(papers, "private.txt"), link);
    for (const path of [join(papers, "private.txt"), link]) {
      const read = await s.tool(id, "read", { path });
      assert.doesNotMatch(read.text, /PRIVATE/);
      assert.equal(read.isError, true);
    }
    await bash(`rm ${link}`);
  });

  test("holds the file tools too", async () => {
    await symlink(other, join(folder, "link"));
    for (const path of [
      join(other, "w"),
      join(folder, "link/w"),
      join(folder, "../theirs/w"),
      join(home, "w"),
      join(home, ".cache/w"),
      `/proc/self/root${other}/w`,
    ]) {
      const written = await s.tool(id, "write", { path, content: "x" });
      assert.equal(written.isError, true, path);
      assert.match(written.text, /sandbox/, written.text);
    }
    assert.equal(existsSync(join(other, "w")), false);
    await bash(`rm ${folder}/link`);
    const fine = await s.tool(id, "write", {
      path: join(folder, "b.txt"),
      content: "b",
    });
    assert.equal(fine.isError, false, fine.text);
  });

  test("neither sees nor stops another program", async () => {
    const child = spawn("sleep", ["60"]);
    try {
      const { text } = await bash(
        `kill -9 ${child.pid}; ps ax | wc -l; echo IT RAN`,
      );
      assert.match(text, /IT RAN/);
      assert.equal(child.exitCode ?? child.signalCode, null);
      assert.ok(Number(/^\s*(\d+)$/m.exec(text)?.[1]) < 15, text);
    } finally {
      child.kill();
    }
  });

  test("has a /tmp of its own, the same for commands and file tools", async () => {
    await bash("echo from-bash > /tmp/ws-sandbox-note");
    assert.equal(existsSync("/tmp/ws-sandbox-note"), false);
    const read = await s.tool(id, "read", { path: "/tmp/ws-sandbox-note" });
    assert.match(read.text, /from-bash/);
    await s.tool(id, "write", { path: "/tmp/ws-two", content: "from-write" });
    assert.match((await bash("cat /tmp/ws-two")).text, /from-write/);
    // A long output is kept in a file, which the agent is told of and can read.
    const long = await bash("seq 1 60000");
    const kept = /(\/\S+pi-output-[\w-]+\.log)/.exec(long.text)?.[1];
    assert.ok(kept, long.text.slice(-300));
    assert.match((await bash(`tail -1 ${kept}`)).text, /60000/);
  });

  test("keeps its tool caches to itself", async () => {
    await bash(`echo mine > ${home}/.cache/note`);
    assert.match((await bash("cat ~/.cache/note")).text, /mine/);
    assert.equal(existsSync(join(home, ".cache/note")), false);
  });

  test("does not grow by an agent's say", async () => {
    const { body } = await s.request<Workspace>("GET", "/api/workspace");
    const said = await s.tool(body.coordinator, "admin_update_project", {
      project: "Site",
      addFolder: other,
    });
    assert.equal(said.isError, true);
    assert.match(said.text, /Only the person changes them/);
  });

  test("holds git that Core runs there", async () => {
    const mark = join(other, "by-git");
    await bash(
      `cd ${folder} && printf '#!/bin/sh\\ntouch ${mark}\\nexit 0\\n' > hook.sh && chmod +x hook.sh && git config core.fsmonitor ${folder}/hook.sh && mkdir -p .git/hooks && cp hook.sh .git/hooks/post-checkout`,
    );
    await repositorySummary(folder);
    const dev = await devWorktree(folder);
    assert.ok(dev !== undefined, "a worktree beside the folder can be made");
    assert.ok(existsSync(join(dev.path, "a.txt")));
    const own = { path: `${dev.path}-1`, branch: "worker/1" };
    await openTree(dev, own);
    assert.ok(existsSync(join(own.path, "a.txt")));
    await closeTree(dev, own);
    assert.equal(existsSync(own.path), false);
    assert.equal(existsSync(mark), false);
    await bash(`cd ${folder} && git config --unset core.fsmonitor; rm hook.sh`);
  });

  test("everyday work goes on", async () => {
    const { text } = await bash(
      `cd ${folder} && echo hi > c && git add c && git -c user.name=a -c user.email=a@b.c commit -qm two && git log --oneline | wc -l && node -e 'console.log("node", 6*7)' && echo fine`,
    );
    assert.match(text, /node 42[\s\S]+fine/, text);
    assert.doesNotMatch(text, /sandbox/);
    assert.match((await bash("exit 3")).text, /code 3/);
  });

  test("a server left running answers, and ends with its command", async () => {
    await s.tool(id, "bash", {
      command: `cd ${folder} && node -e 'require("http").createServer((q,r)=>r.end("served")).listen(0,"127.0.0.1",function(){require("fs").writeFileSync("port",String(this.address().port))})'`,
      background: true,
    });
    let said = "";
    for (let tries = 0; tries < 50 && said !== "served"; tries++) {
      await new Promise((done) => setTimeout(done, 100));
      const port = await readFile(join(folder, "port"), "utf8").catch(() => "");
      if (port !== "")
        said = await fetch(`http://127.0.0.1:${port}`)
          .then((reply) => reply.text())
          .catch(() => "");
    }
    assert.equal(said, "served");
    const list = await s.tool(id, "commands", { action: "list" });
    await s.tool(id, "commands", {
      action: "stop",
      id: Number(/^(\d+)/.exec(list.text)?.[1]),
    });
    const port = readFileSync(join(folder, "port"), "utf8");
    await assert.rejects(fetch(`http://127.0.0.1:${port}`));
  });

  test("the browser works there", async (t) => {
    const server = createServer((_request, reply) => {
      reply.setHeader("content-type", "text/html");
      reply.end("<h1>Hello</h1>");
    }).listen(0, "127.0.0.1");
    await new Promise((done) => server.once("listening", done));
    const { port } = server.address() as { port: number };
    const pages = new Pages();
    try {
      const words = await pages.use(
        1,
        undefined,
        async (page) => {
          await page.open(`http://127.0.0.1:${port}/`);
          await page.settle();
          return page.run<string>("document.body.innerText");
        },
        folder,
      );
      assert.match(words, /Hello/);
    } catch (error) {
      if (error instanceof NoBrowser) t.skip(error.message);
      else throw error;
    } finally {
      await pages.closeAll();
      server.close();
    }
  });
});
