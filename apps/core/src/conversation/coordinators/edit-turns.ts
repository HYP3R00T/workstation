// Athena's own edits in a project's dev worktree: she takes the turn that its workers take, until her answer ends.
import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  devPath,
  devWorktree,
  mainTree,
} from "../../computer/worktrees/checkouts.ts";
import { endTurn, takeFreeTurn } from "../../computer/worktrees/folder-lock.ts";
import { HostPart } from "../host/part.ts";

export class EditTurns extends HostPart {
  /** The folders her edits hold now. */
  readonly #held = new Set<string>();

  /**
   * Why Athena may not edit `path` now, or undefined when she may. In a project with Dev worktree on she edits only that
   * worktree, and takes the turn its workers take, until her own turn ends.
   */
  async refuse(id: number, path: string): Promise<string | undefined> {
    if (id !== this.store.coordinatorId) return undefined;
    const target = resolve(
      this.store.root(),
      path.replace(/^~(?=\/)/, homedir()),
    );
    const inside = (folder: string) => target.startsWith(`${folder}/`);
    for (const project of this.store.state.projects) {
      const folder = project.folders[0];
      if (project.isolation !== true || folder === undefined) continue;
      const top = (await mainTree(folder)) ?? folder;
      if (inside(top)) {
        const dev = await devWorktree(folder);
        if (dev !== undefined && dev.owners !== true)
          return `${project.name} is changed only in its dev worktree: use ${dev.path} instead of ${top}.`;
      }
      const place = inside(devPath(top)) ? devPath(top) : inside(top) && top;
      if (place === false) continue;
      const key = `edits:${place}`;
      if (!takeFreeTurn(place, key))
        return `A worker of ${project.name} is changing ${place} now. Wait for its report, or send this change to that work as a follow-up; do not make it another way.`;
      this.#held.add(key);
    }
    return undefined;
  }

  /** Her answer ended: the workers may have the folders. */
  end(): void {
    for (const key of this.#held) endTurn(key);
    this.#held.clear();
  }
}
