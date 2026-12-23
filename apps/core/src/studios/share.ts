// A studio's code as others would get it, and what to look at before it goes to them: keys, private places and
// addresses, and whether it still works from these files alone. Nothing leaves this computer here.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { ShareLook, ShareNote } from "@workstation/protocol";
import type { StudioManifest } from "@workstation/studio-api";
import { fenced } from "../fence/fence.ts";
import { needSystemProgram } from "../fence/system-programs.ts";
import { redactKeys } from "../logging/redact.ts";
import { maskSecrets } from "../secrets/store.ts";
import { messageOf, RequestError } from "../shared/errors.ts";
import { buildCore, buildWeb } from "./build.ts";
import { type LinkFile, MOST_BYTES, MOST_FILES, treeOf } from "./link.ts";

const run = promisify(execFile);
/** Of one kind of thing, the first ones say enough. */
const MOST_PLACES = 5;

const PRIVATE_FILE =
  /^\.env(?!\.example$)|\.(?:pem|key|p12|pfx|keystore)$|^id_(?:rsa|ed25519|ecdsa)$|^\.(?:npmrc|netrc)$/i;
const DATA_FILE = /\.(?:sqlite|sqlite3|db)(?:-wal|-shm)?$/i;
const PLACE = /(?:\/home|\/Users|[A-Z]:\\+Users)[\\/]+[\w.-]+/;
const ADDRESS =
  /[\w.+-]+@(?!example\.|localhost)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/i;

type Shared = { look: ShareLook; files: LinkFile[] };

/** The files that go: all but those its .gitignore names, and packages. */
async function listed(folder: string): Promise<string[]> {
  const store = await mkdtemp(join(tmpdir(), "workstation-share-"));
  try {
    const git = (...args: string[]) =>
      run(...fenced("git", args), {
        cwd: folder,
        maxBuffer: 20_000_000,
        env: {
          PATH: process.env.PATH,
          HOME: store,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });
    await git("init", "-q", "--bare", "--template=", store);
    const { stdout } = await git(
      ...[`--git-dir=${store}`, `--work-tree=${folder}`],
      ...["-c", "core.bare=false", "ls-files", "-z", "--others"],
      ...["--exclude-standard", "--exclude=node_modules/"],
    );
    return stdout.split("\0").filter((path) => path !== "");
  } finally {
    await rm(store, { recursive: true, force: true });
  }
}

const lineOf = (text: string, at: number) =>
  text.slice(0, at).split("\n").length;

/** The first line that `hide` would change. */
function hiddenLine(text: string, hide: (text: string) => string): number {
  const hidden = hide(text);
  let at = 0;
  while (at < text.length && text[at] === hidden[at]) at += 1;
  return lineOf(text, at);
}

/** What is private, or may be, in the text of one file. */
function privateIn(
  text: string,
  secrets: Record<string, string>,
): [string, number][] {
  const found: [string, number][] = [];
  const masked = (value: string) => maskSecrets(value, secrets);
  if (masked(text) !== text)
    found.push(["One of your saved secrets", hiddenLine(text, masked)]);
  else if (redactKeys(text) !== text)
    found.push(["What looks like a key", hiddenLine(text, redactKeys)]);
  const home = text.indexOf(homedir());
  const place = home >= 0 ? home : (PLACE.exec(text)?.index ?? -1);
  if (place >= 0) found.push(["A folder of a person", lineOf(text, place)]);
  const address = ADDRESS.exec(text);
  if (address !== null)
    found.push(["An email address", lineOf(text, address.index)]);
  return found;
}

/** Builds it from only these files, as on a computer that has nothing else of it. */
async function whyNotBuilt(
  { id, core, web }: StudioManifest,
  files: readonly LinkFile[],
): Promise<string | undefined> {
  const stage = await mkdtemp(join(tmpdir(), "workstation-share-"));
  try {
    const folder = join(stage, id);
    await writeFiles(folder, files);
    if (core !== undefined)
      await buildCore(folder, core, join(stage, "out"), true);
    if (web !== undefined) await buildWeb(id, folder, web, true);
    return undefined;
  } catch (error) {
    return messageOf(error).replaceAll(`${stage}/`, "").slice(0, 600);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function writeFiles(folder: string, files: readonly LinkFile[]) {
  await mkdir(folder, { recursive: true });
  for (const { path, data, run: runs } of files) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), data);
    if (runs) await chmod(join(folder, path), 0o755);
  }
}

async function lookAtShare(
  folder: string,
  manifest: StudioManifest,
  secrets: Record<string, string>,
): Promise<Shared> {
  const notes: ShareNote[] = [];
  const places = new Map<string, string[]>();
  const at = (words: string, place: string) =>
    places.set(words, [...(places.get(words) ?? []), place]);
  const paths = await listed(folder);
  if (paths.length > MOST_FILES)
    throw new RequestError(
      400,
      `It has ${paths.length} files, more than an add-on may have.`,
    );
  const files: LinkFile[] = [];
  let bytes = 0;
  for (const path of paths) {
    const found = await lstat(join(folder, path));
    if (!found.isFile()) {
      at("Left out: a link or another repository", path);
      continue;
    }
    bytes += found.size;
    if (bytes > MOST_BYTES)
      throw new RequestError(
        400,
        "It is over 50 MB, more than an add-on may be.",
      );
    const data = await readFile(join(folder, path));
    files.push({ path, run: (found.mode & 0o100) !== 0, data });
    const name = basename(path);
    if (PRIVATE_FILE.test(name)) at("A file that usually holds keys", path);
    if (DATA_FILE.test(name)) at("A database, which may hold your data", path);
    if (data.includes(0)) continue;
    for (const [words, line] of privateIn(data.toString("utf8"), secrets))
      at(words, `${path}:${line}`);
  }
  for (const [words, all] of places)
    notes.push({
      words,
      places: all.slice(0, MOST_PLACES),
      more: Math.max(0, all.length - MOST_PLACES),
    });
  const say = (words: string) => notes.push({ words, places: [], more: 0 });
  const broken = await whyNotBuilt(manifest, files);
  if (broken !== undefined)
    say(`It does not work from these files alone: ${broken}`);
  if (existsSync(join(folder, ".git")))
    say("Its folder is a repository: older versions in it are not checked");
  if ((manifest.description ?? "") === "")
    say("Its studio.json has no description");
  if (!files.some(({ path }) => /^(?:licen[cs]e|copying)\b/i.test(path)))
    say("It has no license, so others may not know what they may do with it");
  return {
    files,
    look: {
      mark: treeOf(files),
      files: files.map(({ path, data }) => ({ path, size: data.length })),
      notes,
    },
  };
}

/** Writes them to one file; gives its path, in a temporary folder of its own for the caller to remove. */
async function packShare(
  { id, version }: StudioManifest,
  files: readonly LinkFile[],
): Promise<string> {
  const stage = await mkdtemp(join(tmpdir(), "workstation-share-"));
  try {
    await writeFiles(join(stage, id), files);
    const file = join(
      stage,
      `${id}${version === undefined ? "" : `-${version}`}.tar.gz`,
    );
    // Without the name of who packed it.
    await run(needSystemProgram("tar"), [
      ...["--owner=0", "--group=0", "--numeric-owner"],
      ...["-czf", file, "-C", stage, id],
    ]);
    return file;
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

/** With the `mark` of what was shown, also gives the file, which the caller removes with its folder. */
export async function share(
  { folder, manifest }: { folder: string; manifest: StudioManifest },
  secrets: Record<string, string>,
  mark?: string,
): Promise<{ look: ShareLook; file?: string }> {
  const { look, files } = await lookAtShare(folder, manifest, secrets);
  if (mark === undefined) return { look };
  if (mark !== look.mark)
    throw new RequestError(409, "Its files changed meanwhile. Look again.");
  return { look, file: await packShare(manifest, files) };
}
