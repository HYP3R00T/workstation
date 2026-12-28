// Artifacts: pages an agent makes for the person to look at, kept in the owner's folder and never in a project's own:
//
//   ~/Workstation/artifacts/<id>/artifact.json    what it is, and its versions
//   ~/Workstation/artifacts/<id>/<n>.html, .png   each version, and how it looks; a document is <n>.md
//
// The agent works on a file of its own and shows it; what it shows is copied here, so a version stays as the person saw
// it. One that nobody keeps is deleted after a month without a change. The design is docs/designs/artifacts.md.
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import {
  ARTIFACT_DAYS,
  Artifact,
  type ArtifactVersion,
  isDocument,
  type ServerEvent,
} from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { messageOf, RequestError } from "../../base/shared/errors.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import type { ConversationHost } from "../../conversation/host.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { artifactPage, documentPage } from "./page.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_MS = 6 * 60 * 60 * 1000;
const MOST_VERSIONS = 50;
/** Pictures in a page are part of its text. */
const MOST_PAGE = 5 * 1024 * 1024;

type Listener = (
  event: Extract<ServerEvent, { type: "artifacts" | "artifact-shown" }>,
) => void;

type Options = {
  folder: string;
  conversations: Pick<ConversationHost, "folders" | "messages">;
  log: Logger;
  /** The page at an address of the app, as a PDF. */
  print?: (address: string) => Promise<Buffer | undefined>;
  now?: () => number;
};

export type Showing = {
  conversationId: number;
  /** The file to show, as the agent names it. */
  file: string;
  title?: string | undefined;
  note?: string | undefined;
};

/** A title as a folder's name, one that is free. */
function idFor(title: string, taken: (id: string) => boolean): string {
  const name =
    title
      .normalize("NFKD")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .slice(0, 48)
      .replaceAll(/^-+|-+$/g, "") || "artifact";
  for (let at = 1; ; at += 1) {
    const id = at === 1 ? name : `${name}-${at}`;
    if (!taken(id)) return id;
  }
}

const newest = ({ versions }: Artifact): number => versions.at(-1)?.n ?? 0;

export class Artifacts {
  readonly #options: Options;
  readonly #all = new Map<string, Artifact>();
  readonly #listeners = new Set<Listener>();
  readonly #timer: NodeJS.Timeout;
  /** Changes go one after another. */
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(options: Options) {
    this.#options = options;
    this.#timer = setInterval(() => void this.sweep(), SWEEP_MS);
    this.#timer.unref();
  }

  static async open(options: Options): Promise<Artifacts> {
    const artifacts = new Artifacts(options);
    const names = await readdir(options.folder).catch(() => []);
    for (const id of names)
      try {
        const text = await readFile(artifacts.#path(id, "artifact.json"));
        const artifact = Artifact.parse(JSON.parse(text.toString()));
        // Its folder is its name, whatever stands in the file.
        artifacts.#all.set(id, { ...artifact, id });
      } catch (error) {
        options.log.warn("could not read an artifact", {
          id,
          error: messageOf(error),
        });
      }
    await artifacts.sweep();
    return artifacts;
  }

  close(): void {
    clearInterval(this.#timer);
    this.#listeners.clear();
  }

  /** The one changed last comes first. */
  list(): Artifact[] {
    return [...this.#all.values()].sort((a, b) => b.changedAt - a.changedAt);
  }

  /** Sends the list now and on each change, and says when an agent shows one. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    listener({ type: "artifacts", list: this.list() });
    return () => this.#listeners.delete(listener);
  }

  get(id: string): Artifact {
    const artifact = this.#all.get(id);
    if (artifact === undefined)
      throw new RequestError(404, "There is no such artifact.");
    return artifact;
  }

  #path(id: string, name: string): string {
    return join(this.#options.folder, id, name);
  }

  #version(id: string, n: number): ArtifactVersion {
    const version = this.get(id).versions.find((item) => item.n === n);
    if (version === undefined)
      throw new RequestError(404, "There is no such version.");
    return version;
  }

  /** Where a version's text is. */
  #text(artifact: Pick<Artifact, "id" | "file">, n: number): string {
    return this.#path(
      artifact.id,
      `${n}.${isDocument(artifact) ? "md" : "html"}`,
    );
  }

  /** A version as the agent wrote it. */
  source(id: string, n: number): Promise<string> {
    this.#version(id, n);
    return readFile(this.#text(this.get(id), n), "utf8");
  }

  /** A version as a page for a frame of the app. */
  async page(id: string, n: number, dark = false): Promise<string> {
    const source = await this.source(id, n);
    const artifact = this.get(id);
    return isDocument(artifact)
      ? documentPage(source, artifact.title, dark)
      : artifactPage(source);
  }

  async pdf(id: string, n: number): Promise<Buffer> {
    this.#version(id, n);
    const pdf = await this.#options.print?.(`/api/artifacts/${id}/pages/${n}`);
    if (pdf === undefined)
      throw new RequestError(501, "There is no browser to make it with.");
    return pdf;
  }

  /** The path of a version's picture. */
  picture(id: string, n: number): string {
    if (this.#version(id, n).picture !== true)
      throw new RequestError(404, "It has no picture.");
    return this.#path(id, `${n}.png`);
  }

  #change<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(work);
    this.#turn = run.catch(() => {});
    return run;
  }

  #tell(event: Parameters<Listener>[0]): void {
    for (const listener of this.#listeners) listener(event);
  }

  async #save(artifact: Artifact): Promise<Artifact> {
    await writePrivateFile(
      this.#path(artifact.id, "artifact.json"),
      `${JSON.stringify(artifact, null, 2)}\n`,
    );
    this.#all.set(artifact.id, artifact);
    this.#tell({ type: "artifacts", list: this.list() });
    return artifact;
  }

  /** Adds a page to it as its newest version; the oldest go when there are very many. */
  async #add(
    artifact: Omit<Artifact, "versions" | "changedAt">,
    before: readonly ArtifactVersion[],
    html: string,
    note: string | undefined,
  ): Promise<Artifact> {
    const at = this.#now();
    const n = (before.at(-1)?.n ?? 0) + 1;
    await mkdir(this.#path(artifact.id, ""), { recursive: true, mode: 0o700 });
    await writeFile(this.#text(artifact, n), html);
    const versions = [
      ...before,
      { n, at, ...(note === undefined ? {} : { note }) },
    ];
    const gone = versions.splice(0, versions.length - MOST_VERSIONS);
    const saved = await this.#save({ ...artifact, changedAt: at, versions });
    for (const old of gone)
      for (const path of [
        this.#text(artifact, old.n),
        this.#path(artifact.id, `${old.n}.png`),
      ])
        await rm(path, { force: true });
    return saved;
  }

  #now(): number {
    return (this.#options.now ?? Date.now)();
  }

  /** Shows the person the page in a file. The same file again is the next version of the same artifact. */
  show({ conversationId, file, title, note }: Showing): Promise<{
    artifact: Artifact;
    version: number;
    /** It is as it was when it was shown last. */
    same: boolean;
  }> {
    return this.#change(async () => {
      const { folders } = this.#options.conversations;
      if (!/\.(html?|md)$/i.test(file))
        throw new Error(
          "Give an HTML file, or a Markdown file for a document: name.html or name.md.",
        );
      const path = await folders.madeFile(conversationId, file);
      if (path === undefined)
        throw new Error(
          `There is no such file where you may show one from. Write it in ${folders.scratchOf(conversationId)}, creating that folder when needed.`,
        );
      const html = await readOpen(path);
      if (html.trim() === "") throw new Error("The file is empty.");
      if (Buffer.byteLength(html) > MOST_PAGE)
        throw new Error("The page is over 5 MB. Use smaller pictures.");
      const known = this.list().find((item) => item.file === path);
      const name = title?.trim().slice(0, 120) || known?.title;
      if (name === undefined) throw new Error("Give it a title.");
      const same =
        known !== undefined &&
        (await this.source(known.id, newest(known)).catch(() => "")) === html;
      const about = { ...known, title: name, conversationId, file: path };
      const artifact = same
        ? await this.#save({ ...known, title: name, conversationId })
        : await this.#add(
            {
              ...about,
              id: known?.id ?? idFor(name, (id) => this.#all.has(id)),
            },
            known?.versions ?? [],
            html,
            note?.trim().slice(0, 200) || undefined,
          );
      this.#tell({
        type: "artifact-shown",
        id: artifact.id,
        conversationId,
        open: known === undefined || same,
      });
      return { artifact, version: newest(artifact), same };
    });
  }

  /** Keeps how a version looks, for the lists. */
  addPicture(id: string, n: number, png: string): Promise<void> {
    return this.#change(async () => {
      const artifact = this.get(id);
      this.#version(id, n);
      await writeFile(this.#path(id, `${n}.png`), png, "base64");
      await this.#save({
        ...artifact,
        versions: artifact.versions.map((item) =>
          item.n === n ? { ...item, picture: true as const } : item,
        ),
      });
    });
  }

  keep(id: string, kept: boolean): Promise<Artifact> {
    return this.#change(() => {
      const { kept: _was, ...artifact } = this.get(id);
      // Its month begins again when it is let go.
      return this.#save(
        kept
          ? { ...artifact, kept: true }
          : { ...artifact, changedAt: this.#now() },
      );
    });
  }

  /**
   * Makes an older version the newest one. The agent's own file goes back too, unless the agent has gone on with it,
   * and it is told with the person's next message.
   */
  restore(id: string, n: number): Promise<Artifact> {
    return this.#change(async () => {
      const artifact = this.get(id);
      const { picture } = this.#version(id, n);
      const html = await this.source(id, n);
      const { file, conversationId, versions } = artifact;
      const now = await readOpen(file).catch(() => undefined);
      const untouched =
        now !== undefined &&
        now === (await this.source(id, newest(artifact))) &&
        (await realpath(file)) === file;
      if (untouched) await writeFile(file, html);
      const back = await this.#add(
        artifact,
        versions,
        html,
        `Version ${n} again`,
      );
      this.#options.conversations.messages.news.set(
        conversationId,
        `The person took the artifact "${artifact.title}" back to its version ${n}, which is now version ${newest(back)}. ${untouched ? `Your file ${file} is that version again: read it before you change it.` : `Your file ${file} is not: go on from ${this.#text(back, newest(back))}.`}`,
      );
      if (picture !== true) return back;
      const png = await readFile(this.#path(id, `${n}.png`), "base64");
      // After this change, not within it.
      void this.addPicture(id, newest(back), png).catch(() => {});
      return back;
    });
  }

  remove(id: string): Promise<void> {
    return this.#change(async () => {
      this.get(id);
      await rm(this.#path(id, ""), { recursive: true, force: true });
      this.#all.delete(id);
      this.#tell({ type: "artifacts", list: this.list() });
    });
  }

  /** Deletes those that nobody keeps and nobody changed for a month. */
  async sweep(): Promise<void> {
    const old = this.#now() - ARTIFACT_DAYS * DAY_MS;
    for (const { id, kept, changedAt } of this.list())
      if (kept !== true && changedAt < old)
        await this.remove(id).catch((error: unknown) =>
          this.#options.log.warn("could not delete an old artifact", {
            id,
            error: messageOf(error),
          }),
        );
  }
}
