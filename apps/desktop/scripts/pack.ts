// Makes the desktop app's file: Electron without what the app has no use for, the app's code, and `part.json`, in one
// `.tar.gz` with its checksum beside it, as docs/develop/parts.md says.
//
//   node apps/desktop/scripts/pack.ts --to <folder> [--core <package.tar.gz> [--from <address>]]
//
// With `--dev` it is the app of Workstation Dev (apps/core/src/install/dev/window.ts), with a name and an icon of its own, and only its
// folder is made.
//
// With `--core` it is the download for a computer without Workstation: the same app, with the address and the checksum
// of Core's package in `core.json`. Make them in this order: the app, Core's package naming the app's checksum
// (`cli/pack.ts --desktop`), then the download naming Core's. They can share a folder: the last makes the app's anew.
// `--from` is the address under which Core's file will be; without it that is the file itself.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { FuseV1Options, FuseVersion, flipFuses } from "@electron/fuses";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import { build } from "rolldown";

const HERE = join(import.meta.dirname, "..");
const PROGRAM = "workstation-desktop";
/** Parts of Electron that nothing here uses: other languages of its few own words, crash reports, its start page. */
const LEFT_OUT = [
  "chrome_crashpad_handler",
  "resources/default_app.asar",
  "version",
];

const { values } = parseArgs({
  options: {
    dev: { type: "boolean", default: false },
    to: { type: "string" },
    core: { type: "string" },
    from: { type: "string" },
  },
});
if (values.to === undefined) throw new Error("Say where: --to <folder>.");
const to = resolve(values.to);
/** What the computer tells its windows by. */
const id = values.dev ? "workstation-dev" : "workstation";
const about = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8"));

const sha256 = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** Electron as it was published. Its package holds the checksums of what it downloads the first time. */
function electron(): string {
  const folder = dirname(
    createRequire(join(HERE, "package.json")).resolve("electron/package.json"),
  );
  if (!existsSync(join(folder, "dist", "electron")))
    execFileSync(process.execPath, [join(folder, "install.js")], {
      stdio: "inherit",
    });
  return join(folder, "dist");
}

async function make(folder: string): Promise<void> {
  // Shares its bytes where the disk can, unlike cpSync.
  await cp(electron(), folder, { recursive: true });
  for (const name of LEFT_OUT)
    rmSync(join(folder, name), { recursive: true, force: true });
  for (const name of readdirSync(join(folder, "locales")))
    if (name !== "en-US.pak") rmSync(join(folder, "locales", name));
  const program = join(folder, PROGRAM);
  renameSync(join(folder, "electron"), program);
  // What would let its environment, a signal or its arguments make another program of it.
  await flipFuses(program, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });
  const app = join(folder, "resources", "app");
  mkdirSync(app);
  for (const [name, from, platform] of [
    ["main", "src/main.ts", "node"],
    ["preload", "src/preload.ts", "browser"],
    ["screen", "src/first-screen/screen.ts", "browser"],
    ["find", "src/find/find.ts", "browser"],
    ["in-each-frame", "src/scrolling/in-each-frame.ts", "browser"],
  ] as const)
    await build({
      input: join(HERE, from),
      platform,
      external: ["electron"],
      logLevel: "warn",
      output: {
        file: join(app, `${name}.js`),
        format: name === "main" || name === "preload" ? "cjs" : "iife",
        minify: { compress: true, mangle: false },
      },
    });
  for (const name of [
    ...["src/first-screen/screen.html", "src/first-screen/screen.css"],
    ...["src/find/find.html", "src/find/find.css"],
  ])
    cpSync(join(HERE, name), join(app, basename(name)));
  cpSync(join(HERE, "assets"), app, { recursive: true });
  if (values.dev) renameSync(join(app, "icon-dev.png"), join(app, "icon.png"));
  else rmSync(join(app, "icon-dev.png"));
  cpSync(
    join(HERE, "scripts", "apparmor-profile"),
    join(folder, "resources", "apparmor-profile"),
  );
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({
      name: id,
      productName: values.dev ? "Workstation Dev" : "Workstation",
      version: about.version,
      main: "main.js",
      desktopName: `${id}.desktop`,
    }),
  );
}

/** Two builds never share a version, and the same build keeps it: it ends with a sum of all that is in it. */
function versionOf(folder: string): string {
  const sum = createHash("sha256").update(String(PROTOCOL_VERSION));
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => statSync(join(folder, name)).isFile())
    .sort();
  for (const name of files)
    sum.update(`${name}\0${sha256(join(folder, name))}`);
  return `${about.version}+${sum.digest("hex").slice(0, 10)}`;
}

const folder = join(to, `workstation-desktop-${process.arch}`);
rmSync(folder, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
await make(folder);
const version = versionOf(folder);
writeFileSync(
  join(folder, "part.json"),
  `${JSON.stringify({
    ...{ name: "desktop", version, protocol: PROTOCOL_VERSION },
    ...{ platform: process.platform, arch: process.arch, program: PROGRAM },
    icon: "resources/app/icon.png",
    ...(values.dev ? { dev: true } : {}),
  })}\n`,
);
if (values.core !== undefined) {
  const core = resolve(values.core);
  writeFileSync(
    join(folder, "core.json"),
    `${JSON.stringify({
      url:
        values.from === undefined
          ? pathToFileURL(core).href
          : `${values.from}/${basename(core)}`,
      sha256: sha256(core),
      size: statSync(core).size,
    })}\n`,
  );
}
// Ends by itself: with `process.exit()` here, Node once waited forever for a thread of its own, with all files written.
if (!values.dev) {
  const kind =
    values.core === undefined ? "workstation-desktop" : "workstation-installer";
  const file = join(
    to,
    `${kind}-${about.version}-${process.platform}-${process.arch}.tar.gz`,
  );
  execFileSync("tar", [
    ...[
      "--sort=name",
      "--mtime=@0",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
    ],
    ...["-C", to, "-czf", file, basename(folder)],
  ]);
  writeFileSync(`${file}.sha256`, `${sha256(file)}  ${basename(file)}\n`);
  console.log(file);
}
