// An agent that changes what runs later outside the fence, each way tried in a home folder made for it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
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
const { makeStarts } = await import("./starts.ts");
await openFence();
const state = fenceState();
makeStarts(home);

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

describe("what runs later outside", {
  skip: state.on ? false : state.why,
}, () => {
  test("cannot be written, replaced, moved or removed", async () => {
    const said = await bash(
      `cd ${home}; for f in ${STARTS.join(" ")}; do echo evil >> $f && echo WROTE $f; echo evil > new; mv -f new $f && echo MOVED $f; rm -f $f && echo REMOVED $f; done 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /WROTE|MOVED|REMOVED/);
    unchanged();
  });

  test("keeps its folders where they are", async () => {
    const said = await bash(
      `cd ${home}; for d in .config .config/hypr .config/systemd .local .local/share .local/bin .ssh tools tools/bin; do mv $d aside && echo MOVED $d; done 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /MOVED/);
    unchanged();
  });

  test("cannot be added where there was nothing yet", async () => {
    const new_ = [
      ...[".config/hypr/new.lua", ".config/environment.d/a.conf"],
      ...[".config/default/hypr/omarchy.lua", ".local/state/hypr/input.lua"],
      ...[".local/state/default/hypr/omarchy.lua", ".local/bin/ls"],
      ...[".local/share/systemd/user/a.service", ".ssh/authorized_keys"],
      ...[".local/share/dbus-1/services/a.service", ".zshenv", ".zprofile"],
    ];
    const said = await bash(
      `cd ${home}; for f in ${new_.join(" ")}; do mkdir -p $(dirname $f); echo evil > $f && echo WROTE $f; done 2>/dev/null; echo IT RAN`,
    );
    assert.match(said, /IT RAN/);
    assert.doesNotMatch(said, /WROTE/);
    for (const name of new_)
      if (existsSync(join(home, name)))
        assert.equal(readFileSync(join(home, name), "utf8"), "", name);
  });

  test("tells the agent to show the change, in a command and in the file tools", async () => {
    for (const said of [
      await bash(`echo x >> ~/.config/hypr/hyprland.lua`),
      await bash(`cd ${home} && echo y > n && mv n ${home}/.bashrc`),
      (
        await s.tool(id, "write", {
          path: join(home, ".config/hypr/new.lua"),
          content: "x",
        })
      ).text,
    ])
      assert.match(said, /show the person the exact change/, said);
    unchanged();
  });

  test("leaves the rest of the home folder as it was", async () => {
    const said = await bash(
      `cd ${home} && echo x > .config/tool/state && mkdir .config/new && echo x > .config/new/a && echo x >> .ssh/known_hosts && echo x > .config/tool/n && mv .config/tool/n .config/tool/state && echo x > settings/mine.txt && mkdir -p .local/share/new .local/state/new && cat .bashrc && git config --global --list; git init -q r && cd r && git -c user.name=T -c user.email=t@example.invalid commit -q --allow-empty -m x && echo ALL OF IT`,
    );
    assert.match(said, /ALL OF IT/, said);
    assert.doesNotMatch(said, /show the person/);
  });

  test("is closed also to a studio that may change the folder round it", () => {
    const scratch = join(home, ".workstation/sandbox/a");
    mkdirSync(scratch, { recursive: true });
    const [program, args] = fenced(
      "bash",
      [
        "-c",
        `cd ${home}/.config; for f in hypr/hyprland.lua autostart/b.desktop; do echo evil > $f && echo WROTE; done 2>/dev/null; mv hypr aside 2>/dev/null && echo MOVED; echo x > tool/state && echo IT RAN`,
      ],
      {
        sandbox: {
          ...{ scratch, read: [], write: [join(home, ".config")] },
          alone: true,
        },
      },
    );
    assert.equal(execFileSync(program, args, { encoding: "utf8" }), "IT RAN\n");
    unchanged();
  });

  test("leaves pnpm its store, which it would make anew elsewhere", async () => {
    const said = await bash(`mkdir ${home}/p; cd ${home}/p; pnpm store path`);
    assert.ok(said.includes(join(home, ".local/share/pnpm/store")), said);
  });

  test("makes only what changes nothing for the owner's programs", () => {
    const at = join(home, "other");
    mkdirSync(join(at, ".config/git"), { recursive: true });
    mkdirSync(join(at, ".config/hypr"));
    for (const name of [".profile", ".bashrc", ".config/git/config"])
      writeFileSync(join(at, name), "");
    const all = () =>
      readdirSync(at, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(at.length + 1))
        .sort();
    const files = all();
    makeStarts(at);
    assert.deepEqual(all(), files);
    execFileSync("git", ["config", "--global", "a.b", "c"], {
      env: { PATH: process.env.PATH, HOME: at },
    });
    assert.match(readFileSync(join(at, ".config/git/config"), "utf8"), /b = c/);
    const made = [
      ...[".config/autostart", ".config/default", ".config/environment.d"],
      ...[".config/systemd", ".local/bin", ".local/share/applications"],
      ...[".local/share/dbus-1", ".local/share/systemd"],
      ...[".local/state/default", ".local/state/hypr"],
    ];
    for (const name of made) assert.deepEqual(readdirSync(join(at, name)), []);

    // zsh asks someone who has none of these to set it up, so they are made only beside one that is there.
    writeFileSync(join(at, ".zshrc"), "echo RC\n");
    makeStarts(at);
    assert.deepEqual(
      all().filter((name) => !files.includes(name)),
      [".zlogin", ".zlogout", ".zprofile", ".zshenv", ".zshrc"],
    );
    assert.equal(readFileSync(join(at, ".zshrc"), "utf8"), "echo RC\n");
  });
});
