// The sandboxes of the projects that ask for one (../../fence/sandbox.ts), worked out from the workspace at every use.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Project } from "@workstation/protocol";
import { fenceState } from "../../fence/fence.ts";
import { clearTemp, holdSandboxes, type Sandbox } from "../../fence/sandbox.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { dataFolderAt } from "../../storage/home.ts";
import { WORKSTATION_REPO } from "../../worktrees/dev.ts";
import { projectScratch } from "../folders.ts";
import { projectOf } from "../workspace.ts";
import { HostPart } from "./part.ts";

/** What Workstation itself has agents read: what was made for every project, and what comes with it. */
const OWN = ["skills", "agents", "tools", "widgets", "hooks", "mcp"];

export class Sandboxes extends HostPart {
  #root: string | undefined;
  #release = () => {};

  /** Holds projects to their sandboxes, whose own folders are in `machineHome`. */
  start(machineHome: string | undefined): void {
    if (machineHome === undefined) return;
    this.#root = join(machineHome, "sandbox");
    this.#release = holdSandboxes(() => this.#all());
    for (const sandbox of this.#all()) clearTemp(sandbox);
  }

  stop(): void {
    this.#release();
  }

  /** Refuses where a sandbox cannot be made, so that a project never seems to have one. */
  check(): void {
    const fence = fenceState();
    if (this.#root === undefined || !fence.on)
      throw new WorkspaceError(
        409,
        `This computer cannot make a sandbox: ${fence.on ? "there is no machine folder" : fence.why}.`,
      );
  }

  #all(): Sandbox[] {
    return this.store.state.projects
      .filter((project) => project.sandbox === true)
      .map((project) => this.#of(project));
  }

  #of(project: Project): Sandbox {
    const { state } = this.store;
    const owner = this.store.root();
    const scratch = projectScratch(owner, project.name);
    if (this.env.workstationFolder !== undefined)
      mkdirSync(scratch, { recursive: true });
    return {
      scratch: join(this.#root ?? "", project.id),
      write: [
        ...project.folders,
        ...(this.env.workstationFolder === undefined ? [] : [scratch]),
        // The dev worktree, and a worker's own.
        ...state.conversations.flatMap((item) =>
          item.checkout !== undefined &&
          (projectOf(state, item).project?.id === project.id ||
            projectOf(state, this.store.find(item.workerOf)).project?.id ===
              project.id)
            ? [item.checkout.path]
            : [],
        ),
      ],
      read: [
        ...OWN.map((name) => join(owner, name)),
        ...(project.studio === undefined
          ? []
          : [join(dataFolderAt(owner).studioData, project.studio)]),
        join(WORKSTATION_REPO, "skills"),
        // Node may be in a folder that is otherwise not there.
        ...(process.execPath.startsWith(homedir())
          ? [dirname(dirname(process.execPath))]
          : []),
      ],
    };
  }
}
