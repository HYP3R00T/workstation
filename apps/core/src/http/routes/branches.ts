// What is checked out where a conversation works, and switching it. Only the owner switches: the route takes their yes,
// as every change does that owner-only.ts does not list, and no agent or studio has another way to it.

import {
  type Branches,
  type BranchPull,
  type BranchWork,
  type CurrentBranch,
  SwitchBranch,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { branchChanges } from "../../computer/files/branch-changes.ts";
import { pullFrom } from "../../computer/files/git-home.ts";
import { branchWork, currentBranch } from "../../computer/files/git-summary.ts";
import {
  NotSwitched,
  type Repository,
  repositoryIn,
  switchTo,
  worktreeOf,
} from "../../computer/worktrees/branches.ts";
import { turns } from "../../computer/worktrees/folder-lock.ts";
import { folderFor } from "../../conversation/workspace/workspace.ts";
import { type Api, type Call, ownersYes } from "../router.ts";

type Asked = {
  conversation?: number | undefined;
  project?: string | undefined;
};

export function branchesRoutes({ on, projectOf, options }: Api): void {
  const { conversation, log } = options;
  const { store } = conversation;
  const asked = (c: Call): Asked => ({
    conversation: Number(c.query("conversation")),
    project: c.query("project"),
  });
  /** The folder that a conversation, or a new one of a project, works in. */
  const folderOf = ({ conversation: id = 0, project }: Asked) => {
    if (project !== undefined) return projectOf(project).folders[0];
    const found = store.find(id);
    // A conversation outside every project has a folder too, but no branch of the owner's.
    return found === undefined || store.projectIdOf(id) === undefined
      ? undefined
      : folderFor(store.state, found);
  };
  /** The conversations of projects, each with the worktree it works in, if it is one of these. */
  const placed = async ({ worktrees }: Pick<Repository, "worktrees">) => {
    const all = conversation
      .workspace()
      .conversations.filter(({ archived }) => archived !== true);
    // Many share a folder.
    const known = new Map<string, Promise<string | undefined>>();
    return Promise.all(
      all.map(async (item) => {
        const folder = folderOf({ conversation: item.id });
        if (folder === undefined) return { item, at: undefined };
        const at = known.get(folder) ?? worktreeOf(folder, worktrees);
        known.set(folder, at);
        return { item, at: await at };
      }),
    );
  };

  on("GET", "/api/git/branch", async (c): Promise<CurrentBranch> => {
    const folder = folderOf(asked(c));
    return folder === undefined ? {} : currentBranch(folder);
  });
  on("GET", "/api/git/branch/work", async (c): Promise<BranchWork> => {
    const folder = folderOf(asked(c));
    return folder === undefined ? {} : branchWork(folder);
  });
  on("GET", "/api/git/branch/pull", async (c): Promise<BranchPull> => {
    const folder = folderOf(asked(c));
    if (folder === undefined) return {};
    const { branch } = await currentBranch(folder);
    if (branch === undefined) return {};
    const pull = await pullFrom(folder, branch);
    return { branch, ...(pull === undefined ? {} : { pull }) };
  });
  on("GET", "/api/git/branches", async (c): Promise<Branches> => {
    const folder = folderOf(asked(c));
    const found = folder === undefined ? undefined : await repositoryIn(folder);
    if (folder === undefined || found === undefined)
      return { worktrees: [], local: [], remote: [], changes: false };
    const [conversations, review] = await Promise.all([
      placed(found),
      branchChanges(folder).catch(() => undefined),
    ]);
    /** Of several, the worker last at work there, else the project's Lead. */
    const worksIn = (path: string) => {
      const there = conversations.flatMap(({ item, at }) =>
        at === path &&
        (item.checkout !== undefined || item.coordinatorOf !== undefined)
          ? [item]
          : [],
      );
      const newest = there.sort((a, b) => b.updatedAt - a.updatedAt);
      return (newest.find((item) => item.checkout !== undefined) ?? newest[0])
        ?.id;
    };
    return {
      worktrees: found.worktrees.map((tree) => {
        const id = worksIn(tree.path);
        return {
          ...tree,
          ...(tree.path === found.top ? { here: true } : {}),
          ...(id === undefined ? {} : { conversation: id }),
        };
      }),
      local: found.local,
      remote: found.remote,
      changes: (review?.files.length ?? 0) > 0,
    };
  });
  on("POST", "/api/git/switch", async (c) => {
    ownersYes(c);
    const input = await c.body(SwitchBranch);
    const folder = folderOf(input);
    const found = folder === undefined ? undefined : await repositoryIn(folder);
    if (folder === undefined || found === undefined)
      throw new RequestError(404, "There is no repository here.");
    const there = (await placed(found)).filter(({ at }) => at === found.top);
    // Core made this worktree for its branch, and brings together what is committed on that one.
    const own = there.find(({ item }) => item.checkout !== undefined)?.item
      .checkout;
    if (own !== undefined)
      throw new RequestError(
        409,
        `This is the workers' own copy, which stays on ${own.branch}. Switch in the project's folder instead.`,
      );
    const busy = there.flatMap(({ item }) =>
      item.busy || item.helpers !== undefined
        ? [item.coordinatorOf === undefined ? item.title : "The Lead"]
        : [],
    );
    if (turns()[found.top]?.holder.startsWith("edits:") === true)
      busy.push(conversation.workspace().profile.name);
    if (busy.length > 0 && input.anyway !== true)
      throw new RequestError(
        423,
        `${busy[0]}${busy.length === 1 ? "" : ` and ${busy.length - 1} more`} ${busy.length === 1 ? "is" : "are"} working in this folder now, and would go on with the other branch's files.`,
      );
    try {
      await switchTo(folder, input.ref);
    } catch (error) {
      if (error instanceof NotSwitched)
        throw new RequestError(409, error.message);
      throw error;
    }
    log.info(`switched ${found.top} to ${input.ref}`);
  });
}
