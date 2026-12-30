// admin_organize: projects, sections and conversations, made, changed, tidied and deleted.

import {
  arr,
  bool,
  int,
  obj,
  oneOf,
  opt,
  str,
} from "../../../models/engine/schema.ts";
import { cleanUp } from "./cleanup.ts";
import {
  COLOR_HINT,
  createItem,
  deleteItem,
  ICON_HINT,
  renameItem,
} from "./items.ts";
import { updateProject } from "./project.ts";
import { endAgent, startAgent } from "./team.ts";
import { adminTool, need } from "./tool.ts";

export const adminOrganize = adminTool({
  name: "admin_organize",
  card: {
    use: "Making, changing or tidying up projects, sections and conversations.",
    avoid: "Work inside a project: admin_delegate.",
    with: ["admin_list"],
  },
  deferred: true,
  label: "Organize",
  summary:
    "Create, rename, change and delete projects, sections and conversations, start and end agents that work for Athena, and find, archive or delete old ones, asking before deleting.",
  description:
    "Create, rename, update or delete a project, section or conversation, with ids from admin_list, and clean up old conversations. create: a project (only the global coordinator: `name` and `folder`, which the person says yes to on a card; optionally icon and color) or a section (`name`; the global coordinator also names the `project`). An agent (only the global coordinator) is started to work for you, with a lasting conversation: write its file first, as team.md of the skill workstation says, then create it with `name`, its name, and, when it should start by itself, `schedule` and `prompt`; the person says yes to it on a card. rename: `kind`, `id` and `name`. update: change a project's settings (name, icon, color, instructions, auto-compaction, status note) or, only for the global coordinator, its folders; a project coordinator sends Athena a brief update with `report` when work is finished or blocked. delete: `kind` and `id`; a section goes with its conversations, a project with its sections and conversations, and its folders are left alone; an agent (`id` is its name) stops working for you: its schedule goes, its conversation is archived and its file stays. It cannot be undone, so delete only what the person named; if what they said could mean several, list them and ask which. A project coordinator cannot delete its own project. Old conversations nobody touched for a while: always run list_old first and tell the owner how many there are (and which, when few). archive with their `ids` only when the owner asked to. Before delete with `ids`, ask the owner with ask_human, naming the count, and delete only on a yes (archived ones can be restored, deleted ones not). Coordinators and conversations still answering are never included.",
  parameters: obj({
    action: oneOf([
      "create",
      "rename",
      "update",
      "delete",
      "list_old",
      "archive",
    ]),
    kind: opt(
      oneOf(["conversation", "section", "project", "agent"], {
        description:
          "create (a project, section or agent), rename, delete: what it is.",
      }),
    ),
    schedule: opt(
      str({
        description:
          'create an agent: when it starts by itself, as a five-field cron rule in this computer\'s time, such as "0 8,13,18 * * *".',
      }),
    ),
    prompt: opt(
      str({
        description:
          "create an agent: what it does each time its schedule starts it, in a sentence or two.",
      }),
    ),
    id: opt(
      str({
        description:
          "rename, delete: the conversation's number, or the section's or project's id.",
      }),
    ),
    name: opt(str({ description: "create, rename, update: the new name." })),
    project: opt(
      str({
        description:
          "A project's id or name. update: which one; a project coordinator may leave it out. create: the section's. Old conversations: only this project's; without it, every project's and those in none.",
      }),
    ),
    folder: opt(
      str({
        description:
          "create: the project's folder, a full path on this machine.",
      }),
    ),
    makeFolder: opt(
      bool({
        description:
          "create: make the project's folder first. Only allowed inside one of the workspace folders the owner gave the global coordinator.",
      }),
    ),
    icon: opt(str({ description: ICON_HINT })),
    color: opt(str({ description: COLOR_HINT })),
    instructions: opt(
      str({
        description:
          "update: the project's new instructions; empty removes them.",
      }),
    ),
    autoCompaction: opt(
      bool({
        description:
          "update: whether conversations in this project summarize older messages automatically.",
      }),
    ),
    status: opt(
      str({
        description:
          "update: the project's status note, rewritten whole: what is done, in progress and blocked, in a few short lines. Empty removes it.",
      }),
    ),
    report: opt(
      obj({
        outcome: oneOf(["done", "blocked"]),
        task: str({ description: "Short name of the specific request." }),
        summary: str({
          description:
            "One short sentence with the result or the blocker and what's needed.",
        }),
        handoff: opt(
          str({
            description:
              "Athena handoff ID from the original task, if there is one.",
          }),
        ),
      }),
    ),
    addFolder: opt(
      str({
        description:
          "update: a folder to add, a full path. The person says yes to it on a card.",
      }),
    ),
    removeFolder: opt(str({ description: "update: a folder to remove." })),
    olderThanDays: opt(
      int({
        minimum: 0,
        maximum: 3650,
        description:
          "Old conversations: not changed for at least this many days.",
      }),
    ),
    archived: opt(
      oneOf(["include", "only", "exclude"], {
        description:
          'Archived old conversations: "include" (the default for list_old and delete), "only", or "exclude" (the default for archive).',
      }),
    ),
    ids: opt(
      arr(int({ minimum: 1 }), {
        description:
          "archive and delete of old conversations: the numbers from the list you showed the owner. Only those that still match are changed.",
      }),
    ),
  }),
  replay: "unsafe",
  act: (args, w, ops, api, context) => {
    const { action } = args;
    if (action === "update") return updateProject(args, w, ops, api, context);
    const old = () =>
      need(args.olderThanDays, "olderThanDays, the age in days");
    if (action === "list_old" || action === "archive")
      return cleanUp({ ...args, action, olderThanDays: old() }, w, ops);
    if (action === "delete" && args.ids !== undefined) {
      // One call deletes one thing or the old ones, never whichever of the two was not meant.
      if (args.id !== undefined || args.kind !== undefined)
        throw new Error("Give `kind` and `id`, or `ids` of old conversations.");
      return cleanUp({ ...args, action, olderThanDays: old() }, w, ops);
    }
    const kind = need(args.kind, "the kind");
    if (kind === "agent") {
      if (action === "delete")
        return endAgent(need(args.id ?? args.name, "its name"), w, ops);
      if (action !== "create")
        throw new Error("An agent's name is in its file.");
      return startAgent(
        { ...args, name: need(args.name, "its agent's name") },
        w,
        ops,
        api,
        context,
      );
    }
    if (action === "delete")
      return deleteItem({ kind, id: need(args.id, "its id") }, w, ops);
    const name = need(args.name, "a name");
    if (action === "rename")
      return renameItem({ kind, id: need(args.id, "its id"), name }, w, ops);
    if (kind === "conversation")
      throw new Error("Only a project or a section is created here.");
    return createItem({ ...args, kind, name }, w, ops, api, context);
  },
});
