// Add-ons from a link: what one contains and asks for is shown first, exactly that is put in place once the owner says
// yes, an update shows what changes, and removing one puts its folder and data aside. Nothing of it runs before the yes,
// and what a package would run when it is installed never does.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type {
  AddOnChange,
  AddOnList,
  AddOnLook,
  LookAtLink,
  StudioInfo,
} from "@workstation/protocol";
import type { StudioManifest } from "@workstation/studio-api";
import { RequestError } from "../../../base/shared/errors.ts";
import { sha256 } from "../../../base/shared/fingerprint.ts";
import { given } from "../../../base/shared/given.ts";
import { needSystemProgram } from "../../../base/shared/system-programs.ts";
import type { Yeses } from "../../../base/storage/yeses.ts";
import { fenceState } from "../../../safety/fence/fence.ts";
import { staged, withFile, within } from "../../../safety/fence/guard.ts";
import type { StudioConfig } from "../config.ts";
import { askedBy } from "../exchange/asks.ts";
import { partsOf } from "../exchange/brings.ts";
import { apiMisfit, readStudio } from "../manifest.ts";
import { StudioSettings } from "../settings.ts";
import {
  type Fetched,
  fetchSource,
  type LinkFile,
  type Source,
  sameFolder,
  sourceOf,
  treeOf,
} from "./link.ts";

type Ready = {
  look: AddOnLook;
  files: LinkFile[];
  tree: string;
  source: Source;
  asks?: string;
};

/** Why an agent's project may not reach a site; undefined when it may. */
type Reach = (host: string) => string | undefined;

type Port = {
  /** The owner's studio folder, and where the data of each studio goes. */
  home: string;
  data: string;
  config: StudioConfig;
  settings: StudioSettings;
  yeses: Yeses;
  /** Where a studio's code is; undefined when there is none of that id. */
  folderOf: (id: string) => string | undefined;
  /** Stops it and runs `work` while nobody looks for studios, then finds them again. */
  apart: (id: string, work: () => Promise<void>) => Promise<void>;
  enable: (id: string, on: boolean, agreed?: string) => Promise<StudioInfo>;
  /** Takes back where its tools were switched on, and the jobs its models were picked for. */
  forget: (id: string) => Promise<void>;
  agree: (id: string, mark: string) => Promise<void>;
  info: (id: string) => StudioInfo;
  /** For tests: links to folders on this computer work too. */
  files: boolean;
};

/** How many looks are kept for a yes, and the most of a difference that is shown. */
const MOST_READY = 3;
const MOST_DIFF = 200_000;

const stamp = () =>
  `${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}-${randomUUID().slice(0, 4)}`;

export class AddOns {
  readonly #port: Port;
  /** What was looked at last, by its mark: a yes puts in place these very files. */
  readonly #ready = new Map<string, Ready>();

  constructor(port: Port) {
    this.#port = port;
  }

  /** What a look with this mark showed, while it is kept. */
  looked(mark: string): AddOnLook | undefined {
    return this.#ready.get(mark)?.look;
  }

  has(id: string): boolean {
    return (
      this.#port.config.installed(id) !== undefined &&
      this.#port.folderOf(id) === join(this.#port.home, id)
    );
  }

  /** Throws unless it came from a link. */
  check(id: string): void {
    this.#installed(id);
  }

  /** The repositories the owner keeps a list of. */
  get list(): AddOnList {
    return { repositories: [...this.#port.config.repositories] };
  }

  async setList({ repositories }: AddOnList): Promise<AddOnList> {
    const kept = new Map<string, string>();
    for (const link of repositories) {
      const { url, ref = "", path = "" } = sourceOf(link, this.#port.files);
      const key = [url.toLowerCase(), ref, path].join(" ");
      if (!kept.has(key)) kept.set(key, link.trim());
    }
    await this.#port.config.setRepositories([...kept.values()]);
    return this.list;
  }

  /** What is behind a link. Nothing is put in place. */
  async look(
    { link, folder, signIn }: LookAtLink,
    reach?: Reach,
  ): Promise<AddOnLook> {
    const source: Source = {
      ...sourceOf(link, this.#port.files),
      ...given({ path: sameFolder(folder), signIn: signIn || undefined }),
    };
    const got = await this.#fetch(source, reach);
    const { manifest, notes } = await readAt(got.files);
    const { id } = manifest;
    const there = this.#port.folderOf(id);
    if (there !== undefined)
      throw new RequestError(
        409,
        this.#port.config.installed(id)?.url === source.url
          ? `${manifest.name} is installed already. Look for an update instead.`
          : `There is already a studio ${id}, in ${there}.`,
      );
    if (await exists(join(this.#port.home, id)))
      throw new RequestError(
        409,
        `There is already something at ${join(this.#port.home, id)}.`,
      );
    if (await this.#leftOf(manifest))
      notes.push(
        `An earlier studio ${id} left data, settings or keys. Its data is put aside, and the rest is deleted, so that this one gets none of it.`,
      );
    return this.#keep(source, got, manifest, notes);
  }

  /** What an update would change; undefined when there is none. */
  async lookForUpdate(
    id: string,
    reach?: Reach,
  ): Promise<AddOnLook | undefined> {
    const { from, folder } = this.#installed(id);
    const { commit: _commit, tree, ...source } = from;
    const got = await this.#fetch(source, reach);
    if (got.tree === tree) return undefined;
    const { manifest, notes } = await readAt(got.files);
    if (manifest.id !== id)
      throw new RequestError(
        409,
        `What is there now is another add-on, ${manifest.id}.`,
      );
    const old = await filesIn(folder);
    if (treeOf(old) !== tree)
      notes.push(
        "Its files were changed here. The update replaces them; they are put aside.",
      );
    const before = this.#port.info(id).asks?.words ?? [];
    return this.#keep(source, got, manifest, notes, {
      files: changesOf(old, got.files),
      diff: await diffOf(old, got.files),
      asksNew: (this.#asksOf(manifest, false)?.words ?? []).filter(
        (words) => !before.includes(words),
      ),
    });
  }

  /** The owner's yes to what a look with this mark showed. */
  async install(mark: string): Promise<StudioInfo> {
    const ready = this.#ready.get(mark);
    if (ready === undefined)
      throw new RequestError(409, "That was a while ago. Look again.");
    const { look, files, tree, source, asks } = ready;
    const { id, name, commit } = look;
    const { home, config, yeses, folderOf } = this.#port;
    const target = join(home, id);
    const updates = look.update !== undefined;
    if (
      updates !==
      (config.installed(id) !== undefined && folderOf(id) === target)
    )
      throw new RequestError(409, "Its place has changed. Look again.");
    this.#ready.delete(mark);
    const stage = await staged("install");
    const fresh = join(stage, id);
    try {
      await writeNew(fresh, files);
      await this.#port.apart(id, async () => {
        let old: string | undefined;
        if (updates) old = await this.#aside(target, home, id);
        else {
          if (await exists(target))
            throw new RequestError(
              409,
              `There is already something at ${target}.`,
            );
          await this.#clear(look.id);
        }
        await place(fresh, target).catch(async (error: unknown) => {
          if (old !== undefined) {
            await rm(target, { recursive: true, force: true });
            await rename(old, target);
          }
          throw error;
        });
        await config.putBack(target);
        await config.setInstalled(id, { ...source, commit, tree });
      });
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
    yeses.record.add({
      kind: "yes",
      who: "You",
      text: `${updates ? "Updated" : "Installed"} ${name} from ${source.url}, commit ${commit.slice(0, 10)}`,
      subject: `studio:${id}`,
    });
    if (updates && !config.isOn(id)) {
      if (asks !== undefined) await this.#port.agree(id, asks);
      return this.#port.info(id);
    }
    return this.#port.enable(id, true, asks);
  }

  /** Takes it off, with its settings and keys. Its folder and its data go aside; gives where. */
  async remove(id: string): Promise<{ aside: string[] }> {
    const { folder } = this.#installed(id);
    const { home, config, yeses } = this.#port;
    const aside: string[] = [];
    await this.#port.enable(id, false);
    await this.#port.apart(id, async () => {
      aside.push(await this.#aside(folder, home, id));
      const data = await this.#clear(id);
      if (data !== undefined) aside.push(data);
      await config.forget(id);
    });
    await yeses.set(`studio:${id}`, undefined);
    return { aside };
  }

  #fetch(source: Source, reach: Reach = () => undefined): Promise<Fetched> {
    const why = reach(new URL(source.url).hostname);
    if (why !== undefined) throw new RequestError(403, why);
    return fetchSource(source, this.#port.files);
  }

  #installed(id: string) {
    const from = this.#port.config.installed(id);
    const folder = this.#port.folderOf(id);
    // Only where this put it: a folder of the owner's with the same id is not this one.
    if (from === undefined || folder !== join(this.#port.home, id))
      throw new RequestError(400, `${id} did not come from a link.`);
    return { from, folder };
  }

  /** A new one starts with none of the settings an earlier one of its id had. */
  #asksOf(manifest: StudioManifest, fresh: boolean) {
    const { settings, yeses } = this.#port;
    return askedBy(manifest, {
      settings: fresh ? StudioSettings.fresh : settings,
      yeses,
    });
  }

  #keep(
    source: Source,
    { commit, files, tree }: Fetched,
    manifest: StudioManifest,
    notes: string[],
    update?: AddOnLook["update"],
  ): AddOnLook {
    const asks = this.#asksOf(manifest, update === undefined);
    const { id, name, description, version } = manifest;
    const look: AddOnLook = {
      mark: sha256(JSON.stringify([source, commit, tree, asks?.mark, id])),
      ...source,
      commit,
      id,
      name,
      description: description ?? "",
      version: version ?? "0.0.0",
      parts: partsOf(manifest),
      runs: manifest.core !== undefined,
      asks: asks?.words ?? [],
      notes,
      files: files.length,
      size: files.reduce((sum, { data }) => sum + data.length, 0),
      ...given({ update }),
    };
    this.#ready.delete(look.mark);
    this.#ready.set(look.mark, {
      look,
      files,
      tree,
      source,
      ...given({ asks: asks?.mark }),
    });
    for (const old of [...this.#ready.keys()].slice(0, -MOST_READY))
      this.#ready.delete(old);
    return look;
  }

  async #leftOf({ id }: StudioManifest): Promise<boolean> {
    return (
      this.#port.settings.any(id) ||
      (await readdir(join(this.#port.data, id)).catch(() => [])).length > 0
    );
  }

  /** Puts its data aside and deletes its settings and keys. */
  async #clear(id: string): Promise<string | undefined> {
    await this.#port.settings.clear(id);
    await this.#port.forget(id);
    const data = join(this.#port.data, id);
    return (await exists(data))
      ? this.#aside(data, this.#port.data, id)
      : undefined;
  }

  async #aside(path: string, beside: string, id: string): Promise<string> {
    const to = join(beside, ".replaced", `${id}-${stamp()}`);
    await mkdir(dirname(to), { recursive: true });
    await rename(path, to);
    return to;
  }
}

/** Moves the written files to their place, which must be free; copies them where that is on another disk. */
async function place(stage: string, target: string): Promise<void> {
  await rename(stage, target).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== "EXDEV") throw error;
    await cp(stage, target, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  });
}

const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** What the files say they are, and what the owner should know of them. */
async function readAt(
  files: readonly LinkFile[],
): Promise<{ manifest: StudioManifest; notes: string[] }> {
  const folder = await staged("look");
  try {
    await writeNew(
      folder,
      files.filter(({ path }) => path === "studio.json"),
    );
    const found = await readStudio(folder);
    if (found?.manifest === undefined)
      throw new RequestError(400, found?.error ?? "It has no studio.json.");
    const misfit = apiMisfit(found.manifest);
    if (misfit !== undefined) throw new RequestError(400, misfit);
    const notes =
      found.missing.length === 0
        ? []
        : [`Not installed here: ${found.missing.join(", ")}.`];
    return {
      manifest: found.manifest,
      notes: [
        ...notes,
        ...packageNotes(files),
        ...(files.some(({ path }) => /^(AGENTS|CLAUDE)\.md$/.test(path))
          ? ["Agents at work in its project read its AGENTS.md."]
          : []),
        ...(fenceState().on || found.manifest.core === undefined
          ? []
          : ["This computer has no sandbox: its code can use all your files."]),
      ],
    };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function packageNotes(files: readonly LinkFile[]): string[] {
  const text = files.find(({ path }) => path === "package.json")?.data;
  if (text === undefined) return [];
  let about: { scripts?: object; dependencies?: object };
  try {
    about = JSON.parse(text.toString("utf8"));
  } catch {
    return [];
  }
  const needs = Object.keys(about.dependencies ?? {}).filter(
    (name) =>
      !files.some(({ path }) => path.startsWith(`node_modules/${name}/`)),
  );
  return [
    ...(Object.keys(about.scripts ?? {}).some((name) =>
      /^(pre|post)?(install|prepare)$/.test(name),
    )
      ? ["It has scripts to run at installation. They are not run."]
      : []),
    ...(needs.length === 0
      ? []
      : [
          `It needs packages it does not bring, and may not start: ${needs.slice(0, 10).join(", ")}.`,
        ]),
  ];
}

/** Writes files that link.ts found to be plain ones, into a new folder. */
export async function writeNew(
  folder: string,
  files: readonly LinkFile[],
): Promise<void> {
  await mkdir(folder, { recursive: true });
  for (const { path, run, data } of files) {
    const at = join(folder, path);
    await mkdir(dirname(at), { recursive: true });
    await writeFile(at, data, { flag: "wx" });
    await chmod(at, run ? 0o755 : 0o644);
  }
}

/** The files in an installed folder, without what a link in it leads to. */
async function filesIn(folder: string): Promise<LinkFile[]> {
  const found: LinkFile[] = [];
  // An agent may have put a link in its place.
  const real = await realpath(folder);
  if (real !== join(await realpath(dirname(folder)), basename(folder)))
    throw new RequestError(409, `${folder} is a link to somewhere else.`);
  const inside = (path: string) => {
    if (!within(path, real))
      throw new RequestError(409, `${path} is outside the add-on.`);
  };
  for (const entry of await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const at = join(entry.parentPath, entry.name);
    if (at.slice(folder.length).split("/").includes("node_modules")) continue;
    found.push({
      path: at.slice(folder.length + 1),
      run: ((await lstat(at)).mode & 0o100) !== 0,
      data: await withFile(at, false, (steady) => readFile(steady), inside),
    });
  }
  return found;
}

function changesOf(
  old: readonly LinkFile[],
  now: readonly LinkFile[],
): AddOnChange[] {
  const before = new Map(old.map((file) => [file.path, file]));
  const after = new Set(now.map(({ path }) => path));
  return [
    ...now.flatMap(({ path, data, run }): AddOnChange[] => {
      const was = before.get(path);
      return was === undefined
        ? [{ path, kind: "added" }]
        : was.data.equals(data) && was.run === run
          ? []
          : [{ path, kind: "changed" }];
    }),
    ...old.flatMap(({ path }): AddOnChange[] =>
      after.has(path) ? [] : [{ path, kind: "removed" }],
    ),
  ].sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The changed lines, as git shows them. */
async function diffOf(
  old: readonly LinkFile[],
  now: readonly LinkFile[],
): Promise<string> {
  const folder = await staged("diff");
  try {
    await writeNew(join(folder, "a"), old);
    await writeNew(join(folder, "b"), now);
    const text = await new Promise<string>((resolve, reject) =>
      execFile(
        needSystemProgram("git"),
        [
          "diff",
          "--no-index",
          "--no-ext-diff",
          "--no-textconv",
          "--no-color",
          "--no-prefix",
          "a",
          "b",
        ],
        {
          cwd: folder,
          maxBuffer: 200 * 1024 * 1024,
          env: {
            PATH: "/usr/bin:/bin",
            HOME: folder,
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CEILING_DIRECTORIES: folder,
          },
        },
        // 1 says that they differ.
        (error, stdout) =>
          error === null || error.code === 1 ? resolve(stdout) : reject(error),
      ),
    );
    return text.length > MOST_DIFF
      ? `${text.slice(0, MOST_DIFF)}\n[${text.length - MOST_DIFF} more letters]\n`
      : text;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
