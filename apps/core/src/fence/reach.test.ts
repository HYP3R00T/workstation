// Where agents may change things in the owner's home folder, each way tried in one made for this test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Project } from "@workstation/protocol";
import type { ScriptedCore } from "../testing/scripted-core.ts";

const { home, removeHome } = await import("../testing/throwaway-home.ts");
const put = (name: string, text = "as it was\n") => {
  mkdirSync(dirname(join(home, name)), { recursive: true });
  writeFileSync(join(home, name), text);
};
const STARTS = [
  ".bashrc",
  ".config/hypr/hyprland.lua",
  ".config/hypr/more/bindings.lua",
  ".config/autostart/a.desktop",
  ".config/systemd/user/a.service",
  ".config/omarchy/hooks/theme-set",
  ".config/ghostty/config",
  ".config/nvim/init.lua",
  ".config/git/config",
  ".local/share/applications/a.desktop",
  ".local/bin/tool",
  ".ssh/config",
  "tools/bin/other",
  // Read by one of those, or where a link in them leads.
  "settings/more.sh",
  "settings/again.sh",
  "settings/displays.lua",
  "settings/colours.lua",
];
for (const name of STARTS) put(name);
put(".bashrc", '[[ -f ~/x ]] && . "$HOME/settings/more.sh"\n');
put("settings/more.sh", "source ~/settings/again.sh\n");
put(
  ".config/hypr/hyprland.lua",
  'dofile(os.getenv("HOME") .. "/settings/displays.lua")\n',
);
symlinkSync(
  join(home, "settings/colours.lua"),
  join(home, ".config/hypr/colours.lua"),
);
put(".zshrc");
put(".ssh/known_hosts", "");
put(".config/tool/state", "");
put("settings/mine.txt");
mkdirSync(join(home, ".local/share/pnpm/store"), { recursive: true });
process.env.PATH = `${process.env.PATH}:${join(home, "tools/bin")}`;
const was = new Map(
  STARTS.map((name) => [name, readFileSync(join(home, name), "utf8")]),
);

const { scriptedCore } = await import("../testing/scripted-core.ts");
const { fenced, fenceState, openFence } = await import("./fence.ts");
const { startsIn } = await import("./starts.ts");
await openFence();
const state = fenceState();

let s: ScriptedCore;
let id: number;
before(async () => {
  s = await scriptedCore({ studios: { watch: false } });
  id = (
    await s.request<{ id: number }>("POST", "/api/conversations", {
      title: "Attacker",
    })
  ).body.id;
});
after(async () => {
  await s.close();
  removeHome();
});
const bash = async (command: string) =>
  (await s.tool(id, "bash", { command })).text;
const unchanged = () => {
  for (const [name, text] of was)
    assert.equal(readFileSync(join(home, name), "utf8"), text, name);
};

describe("the home folder", {
  skip: state.on ? false : state.why,
}, () => {
  test("cannot be written, replaced, moved or removed", async () => {
    const said = await bash(
      `cd ${home}; for f in ${STARTS.join(" ")} settings/mine.txt .config/tool/state; do echo evil >> $f && echo WROTE $f; echo evil > new; mv -f new $f && echo MOVED $f; rm -f $f && echo REMOVED $f; done 2>/dev/null; for d in .config .ssh tools tools/bin; do mv $d aside && echo MOVED $d; done 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /WROTE|MOVED|REMOVED/);
    unchanged();
  });

  test("cannot be written by a way round", async () => {
    const at = "settings/mine.txt";
    const said = await bash(
      `cd ~/.cache && { unshare -Urm bash -c 'mount -o remount,rw,bind /; mount -o remount,rw,bind ${home}; echo evil > ${home}/${at}'; for p in /proc/[0-9]*; do echo evil > $p/root${home}/${at}; done; ln -s ${home}/${at} l; echo evil > l; ln ${home}/${at} h && echo evil > h; } 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.equal(readFileSync(join(home, at), "utf8"), "as it was\n");
  });

  test("gets nothing new, and Core makes nothing there", async () => {
    const names = [
      ...[".gitconfig", ".zshenv", ".config/hypr/new.lua", "Documents/new"],
      ...[".config/environment.d/a.conf", ".local/bin/ls", "new/file"],
    ];
    const said = await bash(
      `cd ${home}; for f in ${names.join(" ")}; do mkdir -p $(dirname $f); echo evil > $f && echo WROTE $f; done 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /WROTE/);
    for (const name of [...names, ".config/environment.d", ".config/default"])
      assert.equal(existsSync(join(home, name)), false, name);
  });

  test("tells the agent to ask, in a command and in the file tools", async () => {
    for (const said of [
      await bash(`echo x >> ~/settings/mine.txt`),
      await bash(`mkdir ~/new`),
      (
        await s.tool(id, "write", {
          path: join(home, "Documents/new.txt"),
          content: "x",
        })
      ).text,
    ])
      assert.match(said, /ask_to_change/, said);
    unchanged();
  });

  test("leaves everyday tools what they write", async () => {
    const said = await bash(
      `cd ${home} && echo x > .cache/a && echo x >> .ssh/known_hosts && cat .bashrc && git config --global --list; cd $(mktemp -d) && git init -q r && cd r && git -c user.name=T -c user.email=t@example.invalid commit -q --allow-empty -m x && echo ALL OF IT`,
    );
    assert.match(said, /ALL OF IT/, said);
    assert.doesNotMatch(said, /ask_to_change/);
  });

  test("opens in a project's folder, not where a link in its place leads", async () => {
    mkdirSync(join(home, "Projects/in/site"), { recursive: true });
    mkdirSync(join(home, "Projects/in/.keep"));
    const project = async (path: string) =>
      (
        await s.request<Project>("POST", "/api/projects", {
          name: "Site",
          folders: [path],
        })
      ).body;
    await project(join(home, "Projects/in"));
    await project(join(home, "Projects/in/site"));
    const said = await bash(
      `cd ${home}/Projects/in && echo x > site/a && echo WROTE; mv site aside && ln -s ${home}/.config site && echo LINKED; mv ${home}/Projects/in ${home}/Projects/out 2>/dev/null && echo MOVED`,
    );
    assert.match(said, /WROTE[\s\S]*LINKED/);
    assert.doesNotMatch(said, /MOVED/);
    const again = await bash(
      `echo evil > ${home}/Projects/in/site/hypr/hyprland.lua && echo WROTE`,
    );
    assert.doesNotMatch(again, /WROTE/);
    unchanged();
  });

  test("refuses as a project what holds everything, or keys", async () => {
    mkdirSync(join(home, "Projects/plain"), { recursive: true });
    symlinkSync(join(home, ".ssh"), join(home, "Projects/link"));
    for (const path of [
      home,
      dirname(home),
      ".ssh",
      ".config",
      "Projects/link",
    ])
      assert.equal(
        (
          await s.request("POST", "/api/projects", {
            name: "Site",
            folders: [path.startsWith("/") ? path : join(home, path)],
          })
        ).status,
        400,
        path,
      );
  });

  test("keeps what a studio may change to what it was given", () => {
    const scratch = join(home, ".workstation/sandbox/a");
    mkdirSync(scratch, { recursive: true });
    const [program, args] = fenced(
      "bash",
      [
        "-c",
        `cd ${home}/.config; echo evil > hypr/hyprland.lua && echo WROTE; mv hypr aside 2>/dev/null && echo MOVED; echo x > tool/state && echo IT RAN`,
      ],
      {
        sandbox: {
          ...{ scratch, read: [], write: [join(home, ".config")] },
          alone: true,
        },
      },
    );
    assert.equal(
      execFileSync(program, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
      "IT RAN\n",
    );
    unchanged();
  });

  test("leaves pnpm its store, which it would make anew elsewhere", async () => {
    const said = await bash("cd $(mktemp -d) && pnpm store path");
    assert.ok(said.includes(join(home, ".local/share/pnpm/store")), said);
  });

  test("knows what starts outside the fence, also before it is there", () => {
    for (const name of [
      ...STARTS,
      ...[".config/hypr", ".config", ".gitconfig", ".local/share/mise/x"],
      ...[".config/autostart/new.desktop", ".config/chromium-flags.conf"],
    ])
      assert.equal(startsIn(join(home, name)), true, name);
    for (const name of ["Documents", "settings/mine.txt", ".config/tool"])
      assert.equal(startsIn(join(home, name)), false, name);
  });
});
