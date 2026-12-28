// The sandboxes of the projects that ask for one (safety/fence/sandbox.ts), worked out from the workspace at every use.
import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Project } from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { CODE } from "../../base/storage/app.ts";
import { dataFolderAt } from "../../base/storage/home.ts";
import { fenceState } from "../../safety/fence/fence.ts";
import { limitNetwork } from "../../safety/fence/network.ts";
import { whyNever } from "../../safety/fence/reach.ts";
import {
  clearTemp,
  holdSandboxes,
  type Sandbox,
} from "../../safety/fence/sandbox.ts";
import { HostPart } from "../host/part.ts";
import { projectOf } from "./workspace.ts";
import { projectScratch } from "./workstation-folder.ts";

/** What Workstation itself has agents read: what was made for every project, and what comes with it. */
const OWN = ["skills", "agents", "tools", "widgets", "hooks", "mcp"];

export class Sandboxes extends HostPart {
  #root: string | undefined;
  #release = () => {};

  /** Holds projects to their sandboxes, whose own folders are in `machineHome`. */
  async start(machineHome: string | undefined): Promise<void> {
    if (machineHome === undefined) return;
    this.#root = join(machineHome, "sandbox");
    this.#release = holdSandboxes(() => this.#all());
    for (const project of this.store.state.projects) {
      if (project.sandbox !== true) continue;
      clearTemp(this.#of(project));
      // Without it, nothing runs there.
      await this.limit(project).catch((error: unknown) =>
        this.env.log.error(`no limited network for project ${project.id}`, {
          error,
        }),
      );
    }
  }

  async stop(): Promise<void> {
    this.#release();
    for (const { id } of this.store.state.projects)
      await limitNetwork(this.#scratch(id), undefined);
  }

  #scratch(id: string): string {
    return join(this.#root ?? "", id);
  }

  /** Makes the network of a project as its settings say, before they count. */
  async limit(project: Project): Promise<void> {
    if (this.#root === undefined) return;
    await limitNetwork(
      this.#scratch(project.id),
      project.sandbox === true ? project.network : undefined,
    );
  }

  /** A deleted project's temporary folder and caches go with it. */
  async forget(id: string): Promise<void> {
    if (this.#root === undefined) return;
    await limitNetwork(this.#scratch(id), undefined);
    await rm(this.#scratch(id), { recursive: true, force: true });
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
      scratch: this.#scratch(project.id),
      sites: project.network,
      write: [
        ...project.folders.filter((folder) => whyNever(folder) === undefined),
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
        join(CODE, "skills"),
        // The script that runs a command on another computer.
        join(CODE, "apps/core/src/computer/computers"),
        // Node may be in a folder that is otherwise not there.
        ...(process.execPath.startsWith(homedir())
          ? [dirname(dirname(process.execPath))]
          : []),
      ],
    };
  }
}
