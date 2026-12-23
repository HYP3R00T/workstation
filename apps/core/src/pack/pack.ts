// The package: Workstation as one folder that runs wherever it is put, with nothing installed first. An update builds
// one (lifecycle/update.ts); an installer or a desktop app takes the same.
//
//   package.json          what it is: see Package
//   bin/workstation       the command; `bin/workstation run` is Core
//   bin/node              the Node it runs on
//   core/                 Core and the programs apart from it, as JavaScript (bundle.ts)
//   apps/web/dist/        the page, which Core serves
//   apps/core, packages, skills, studios
//                         the source: what Core reads from it, what studios are built with, and for the owner to look at
//   node_modules/         the packages with compiled parts
//   licences.json         the packages it is made of
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import { listLicences } from "../machine/licences.ts";
import { LITTLE_MEMORY, LITTLE_MEMORY_ENV } from "../shared/little-memory.ts";
import {
  type Download,
  PACKAGE_FORMAT,
  type Package,
  type Part,
} from "../storage/app.ts";
import { BUNDLES, bundle, WHOLE } from "./bundle.ts";

const ENV = Object.entries(LITTLE_MEMORY_ENV)
  .map(([name, value]) => `${name}=${value}`)
  .join(" ");

const COMMAND = `#!/bin/sh
# Workstation: \`workstation help\` says what it does.
here=$(dirname "$(readlink -f "$0")")
case "\${1:-}" in
run) shift; exec env ${ENV} "$here/node" ${LITTLE_MEMORY.join(" ")} "$here/../${BUNDLES}/main.js" --page "$@" ;;
*) exec "$here/node" "$here/../${BUNDLES}/workstation.js" "$@" ;;
esac
`;

/** Source the package has no use for. */
const LEFT_OUT =
  /(^|\/)(node_modules|fixtures|testing|dist|live)$|\.test\.tsx?$|\.tsbuildinfo$/;
/** What a package has beside what runs: sources, types, and what was compiled for other systems. */
const NOT_RUN =
  /\.(map|md|d\.[cm]?ts|pdb|gyp|c|cc|h)$|\/(third_party|deps|src|typings|scripts|node-addon-api)$/;

const copy = (from: string, to: string, skip: RegExp): void =>
  cpSync(from, to, {
    recursive: true,
    dereference: true,
    mode: constants.COPYFILE_FICLONE,
    filter: (path) => path === from || !skip.test(path),
  });

type About = {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};
const aboutOf = (folder: string): About =>
  JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));

/** Where a package is, for the one in `from` that needs it. */
function folderOf(name: string, from: string): string | undefined {
  for (const at of createRequire(join(from, "package.json")).resolve.paths(
    name,
  ) ?? [])
    if (existsSync(join(at, name, "package.json")))
      return realpathSync(join(at, name));
  return undefined;
}

/** Copies packages with what they need, each once: two versions of one package among them would stop it. */
function takePackages(core: string, into: string): void {
  const taken = new Map<string, string>();
  const take = (name: string, from: string, needed: boolean): void => {
    const folder = folderOf(name, from);
    if (folder === undefined) {
      if (needed) throw new Error(`${name} is not installed.`);
      return;
    }
    if (taken.has(name)) {
      if (taken.get(name) !== folder)
        throw new Error(`${name} is there in two versions.`);
      return;
    }
    taken.set(name, folder);
    copy(folder, join(into, name), NOT_RUN);
    const { dependencies = {}, optionalDependencies = {} } = aboutOf(folder);
    for (const next of Object.keys(dependencies))
      take(next, folder, !(next in optionalDependencies));
    for (const next of Object.keys(optionalDependencies))
      if (!/wasm/.test(next)) take(next, folder, false);
  };
  for (const name of WHOLE) take(name, core, true);
}

/** Makes the package of the source in `source`, whose packages are installed and whose page is built. */
export async function pack(
  source: string,
  into: string,
  from: Pick<Package, "commit" | "subject" | "desktop">,
  page = join(source, "apps/web/dist"),
): Promise<Package> {
  if (existsSync(into) && readdirSync(into).length > 0)
    throw new Error(`${into} is not empty.`);
  if (!existsSync(join(page, "index.html")))
    throw new Error("Build the page first: mise run build.");
  mkdirSync(join(into, "bin"), { recursive: true });
  const read = await bundle(source, join(into, BUNDLES));
  for (const folder of [
    ...["apps/core/src", "apps/core/package.json"],
    ...["packages", "studios", "skills/builtin"],
  ])
    copy(join(source, folder), join(into, folder), LEFT_OUT);
  copy(page, join(into, "apps/web/dist"), LEFT_OUT);
  const modules = join(into, "node_modules");
  const core = join(source, "apps/core");
  takePackages(core, modules);
  for (const [path, to] of read) {
    mkdirSync(dirname(join(into, to)), { recursive: true });
    copyFileSync(path, join(into, to));
  }
  // The engine's own tools, whose code Preferences shows.
  const engine = "@earendil-works/pi-durable";
  const engineFolder = folderOf(engine, core) ?? "";
  for (const part of ["package.json", "dist/tools", "dist/codemode"])
    copy(join(engineFolder, part), join(modules, engine, part), NOT_RUN);
  writeFileSync(
    join(into, "licences.json"),
    `${JSON.stringify(await listLicences(source))}\n`,
  );
  const node = join(into, "bin/node");
  copyFileSync(process.execPath, node, constants.COPYFILE_FICLONE);
  const command = join(into, "bin/workstation");
  writeFileSync(command, COMMAND);
  for (const path of [node, command]) chmodSync(path, 0o755);
  const made: Package = {
    name: "workstation",
    version: aboutOf(core).version,
    type: "module",
    private: true,
    format: PACKAGE_FORMAT,
    ...{ platform: process.platform, arch: process.arch },
    node: process.versions.node,
    protocol: PROTOCOL_VERSION,
    ...from,
    builtAt: new Date().toISOString(),
  };
  // Last: a folder with it is whole.
  writeFileSync(
    join(into, "package.json"),
    `${JSON.stringify(made, null, 2)}\n`,
  );
  return made;
}

/** What a package says of the desktop app in `file`: which it is, and how to know it when it comes from `url`. */
export function downloadOf(
  file: string,
  url: string = pathToFileURL(file).href,
): Download {
  const part = execFileSync(
    "tar",
    ["-xzOf", file, "--wildcards", "--no-wildcards-match-slash", "*/part.json"],
    { encoding: "utf8" },
  );
  const { version, protocol } = JSON.parse(part) as Part;
  return { version, protocol, url, sha256: checksum(file) };
}

const checksum = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** The package as one file, for another computer, with its checksum in a file beside it. */
export function packFile(folder: string, into: string): string {
  const { version, platform, arch } = aboutOf(folder) as About & Package;
  const name = `workstation-${version}-${platform}-${arch}`;
  const file = join(into, `${name}.tar.gz`);
  execFileSync("tar", [
    ...["-C", dirname(folder), "-czf", file],
    `--transform=s,^${basename(folder)},${name},`,
    relative(dirname(folder), folder),
  ]);
  writeFileSync(`${file}.sha256`, `${checksum(file)}  ${basename(file)}\n`);
  return file;
}
