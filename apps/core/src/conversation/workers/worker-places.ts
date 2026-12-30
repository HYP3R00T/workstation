// Where a project's workers change code: the dev worktree, in turns, or a worktree each when the project lets several
// work at once. The first one there still gets the dev worktree itself, unless that is the owner's folder. The git side is
// worktrees/.
import type { Project } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import {
  type Checkout,
  devWorktree,
  syncDev,
} from "../../computer/worktrees/checkouts.ts";
import {
  endTurn,
  takeFreeTurn,
  takeTurn,
} from "../../computer/worktrees/folder-lock.ts";
import { makeReady } from "../../computer/worktrees/prepare.ts";
import {
  besides,
  bringIn,
  closeTree,
  isOwn,
  openTree,
  ownTree,
} from "../../computer/worktrees/worker-trees.ts";
import { HostPart } from "../host/part.ts";

export class WorkerPlaces extends HostPart {
  /** The place for the worker that `key` names, once it is its turn there. Undefined where there is no worktree to give. */
  async take(parentId: number, key: string): Promise<Checkout | undefined> {
    const parent = this.store.find(parentId);
    if (parent?.coordinatorOf === undefined) return undefined;
    const project = this.store.state.projects.find(
      (item) => item.id === parent.coordinatorOf,
    );
    const folder = project?.folders[0];
    if (project?.isolation !== true || folder === undefined) return undefined;
    const dev = await devWorktree(folder);
    if (dev === undefined) {
      // Outside git there is no worktree to give: the project's workers take turns in its folder instead.
      this.env.log.info(
        `project ${project.id}: ${folder} is not a git repository with a commit, so its workers take turns`,
      );
      await takeTurn(folder, key);
      return undefined;
    }
    // The owner's folder is never a worker's: there each has its own, one after the other or all at once.
    if (dev.owners === true && project.parallel !== true)
      await takeTurn(besides(dev), key);
    if (
      dev.owners === true ||
      (project.parallel === true && !takeFreeTurn(dev.path, key))
    ) {
      const own = await ownTree(dev, key);
      this.env.log.info(`project ${project.id}: worktree ${own.path}`);
      return this.#ready(project, folder, own);
    }
    // One dev worktree per repository: its workers take turns in it, and each turn starts from the main branch's
    // latest commits when nothing is left uncommitted.
    await takeTurn(dev.path, key);
    const synced = await syncDev(dev).catch(() => "");
    this.env.log.info(
      `project ${project.id}: dev worktree ${dev.path}: ${synced}`,
    );
    return this.#ready(project, folder, dev);
  }

  /** The place with what the owner has each new worktree get. */
  async #ready(
    project: Project,
    folder: string,
    checkout: Checkout,
  ): Promise<Checkout> {
    const ready = await makeReady(folder, checkout, project.newWorktree);
    if (ready !== undefined)
      this.env.log.info(
        `project ${project.id}: made ${checkout.path} ready: ${ready}`,
      );
    const { path, branch } = checkout;
    return { path, branch, ...given({ ready }) };
  }

  async #own(
    id: number,
  ): Promise<
    | { dev: Checkout; own: Checkout; project: Project; folder: string }
    | undefined
  > {
    const own = this.store.find(id)?.checkout;
    if (own === undefined || !isOwn(own)) return undefined;
    const parent = this.store.find(this.store.find(id)?.workerOf);
    const project = this.store.state.projects.find(
      (item) => item.id === parent?.coordinatorOf,
    );
    const folder = project?.folders[0];
    if (project === undefined || folder === undefined) return undefined;
    const dev = await devWorktree(folder);
    return dev === undefined ? undefined : { dev, own, project, folder };
  }

  /** Before a worker is sent more: its own worktree may have gone after the last merge. */
  async ready(id: number): Promise<void> {
    const place = await this.#own(id);
    if (place === undefined) return;
    await openTree(place.dev, place.own);
    await this.#ready(place.project, place.folder, place.own);
  }

  /** Merges what a worker with a worktree of its own did into dev, once dev is free; how it went, or undefined. */
  async land(id: number): Promise<string | undefined> {
    const place = await this.#own(id);
    if (place === undefined) return undefined;
    const key = `land:${id}`;
    await takeTurn(place.dev.path, key);
    try {
      const said = await bringIn(place.dev, place.own);
      this.env.log.info(`worker ${id}: ${said}`);
      return said;
    } catch (error) {
      this.env.log.warn(`could not merge the work of worker ${id}`, { error });
      return `Not merged. Its work is on the branch ${place.own.branch}, in ${place.own.path}.`;
    } finally {
      endTurn(key);
    }
  }

  /** A worker that was stopped: its worktree goes when dev has all of it, and stays otherwise. */
  async close(id: number): Promise<void> {
    const place = await this.#own(id);
    if (place === undefined) return;
    await closeTree(place.dev, place.own).catch((error: unknown) =>
      this.env.log.warn(`could not remove the worktree of worker ${id}`, {
        error,
      }),
    );
  }
}
