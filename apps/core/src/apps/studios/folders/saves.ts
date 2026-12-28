// Save points of a studio's code: how its files were each time it loaded without an error, and before each way back.
// They are apart from any repository of the owner's (computer/files/snapshots.ts), so nothing of theirs is touched.
import { mkdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { StudioSave } from "@workstation/protocol";
import { RequestError } from "../../../base/shared/errors.ts";
import { writePrivateFile } from "../../../base/storage/home.ts";
import { FolderLeftOut, Snapshots } from "../../../computer/files/snapshots.ts";

/** Work goes on file by file: of the points closer together than this, only the first and the last are kept. */
const APART_MS = 10 * 60_000;
const KEEP = 50;
const NAMED = 5;

type Point = Omit<StudioSave, "now"> & { tree: string };

export class Saves {
  readonly #home: string;
  readonly #file: string;
  readonly #snapshots: Snapshots;
  #points: Point[] | undefined;

  constructor(home: string, id: string) {
    this.#home = home;
    this.#file = join(home, `${id}.json`);
    // Named after the studio, so that they stay with it when its folder moves.
    this.#snapshots = new Snapshots(home, id);
  }

  async #read(): Promise<Point[]> {
    this.#points ??= JSON.parse(
      await readFile(this.#file, "utf8").catch(() => "[]"),
    ) as Point[];
    return this.#points;
  }

  /** Newest first. */
  async list(folder: string): Promise<StudioSave[]> {
    const points = await this.#read();
    if (points.length === 0) return [];
    const { tree } = await this.#snapshots.take(await realpath(folder));
    const now = points.findLastIndex((point) => point.tree === tree);
    return points
      .map(({ tree: _tree, ...point }, at) => ({
        ...point,
        ...(at === now ? { now: true } : {}),
      }))
      .toReversed();
  }

  /** Keeps the code as it is now. `worked` says that it loaded; else it is kept only because it is about to change. */
  async save(
    folder: string,
    about: { version: string; worked: boolean },
    at = Date.now(),
  ): Promise<void> {
    const points = await this.#read();
    const root = await realpath(folder);
    await mkdir(this.#home, { recursive: true, mode: 0o700 });
    let tree: string;
    try {
      ({ tree } = await this.#snapshots.take(root));
    } catch (error) {
      if (error instanceof FolderLeftOut) return;
      throw error;
    }
    const id = (points.at(-1)?.id ?? 0) + 1;
    const last = points.at(-1);
    if (last?.tree === tree) return;
    const before = points.at(-2);
    if (
      about.worked &&
      last?.worked === true &&
      before !== undefined &&
      at - last.at < APART_MS &&
      last.at - before.at < APART_MS
    )
      points.pop();
    const from = points.at(-1);
    const files =
      from === undefined
        ? []
        : (await this.#snapshots.between(root, from.tree, tree)).map(
            ({ path }) => path,
          );
    points.push({
      id,
      at,
      ...about,
      files: files.slice(0, NAMED),
      more: Math.max(0, files.length - NAMED),
      tree,
    });
    points.splice(0, points.length - KEEP);
    await this.#snapshots.hold(
      root,
      points.map((point) => point.tree),
    );
    await writePrivateFile(this.#file, JSON.stringify(points));
  }

  /** Puts the code back as it was then, once it is kept as it is now. Gives the files that would not go back. */
  async back(folder: string, id: number, version: string): Promise<string[]> {
    const point = (await this.#read()).find((item) => item.id === id);
    if (point === undefined)
      throw new RequestError(404, "There is no such save point any more.");
    await this.save(folder, { version, worked: false });
    const root = await realpath(folder);
    const { tree } = await this.#snapshots.take(root);
    const left: string[] = [];
    for (const { path, before, after } of await this.#snapshots.between(
      root,
      tree,
      point.tree,
    ))
      if (!(await this.#snapshots.put(root, path, before, after)))
        left.push(path);
    return left;
  }
}
