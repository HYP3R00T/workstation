// admin_tasks: the owner's tasks and parked ideas, for Athena.

import type { TaskItem } from "@workstation/protocol";
import { given } from "../../../base/shared/given.ts";
import { int, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { projectFor, type Where } from "./scope.ts";
import { adminTool, need } from "./tool.ts";

const show = (w: Where, item: TaskItem): string => {
  const project = w.workspace.projects.find(({ id }) => id === item.projectId);
  return [
    `[task:${item.id}] ${item.text}`,
    ...(project === undefined ? [] : [project.name]),
    ...(item.conversationId === undefined
      ? []
      : [`from [conversation:${item.conversationId}]`]),
    `${item.kind === "idea" ? "parked" : "added"} ${new Date(item.at).toISOString().slice(0, 10)}`,
    ...(item.done === undefined ? [] : ["done"]),
  ].join(" | ");
};

export const adminTasks = adminTool({
  name: "admin_tasks",
  globalOnly: true,
  label: "Tasks and parked ideas",
  summary:
    "Keep the owner's list of tasks and parked ideas, which Home shows: add, park, take up again, finish and forget.",
  card: {
    use: "What the owner decided to do, and ideas they want to come back to.",
    avoid: "Work handed to an agent, which the ledger follows: admin_work.",
    with: ["admin_work", "admin_delegate"],
  },
  description:
    'The owner\'s own list, which Home shows them: tasks they decided on, and ideas parked for later. It is not the work ledger. park: keep an idea when they say "park this", "later" or "some other time": give text, or the id of a task to park. add: a task they decided on, or with the id of a parked idea, make it one. Only what they said or agreed to: suggest a task of your own in your answer first. finish: it is done. forget: it goes for good, when they say so. list: both, with where each was said. Write text so that they know it again in a month, in one sentence, in their words. Name the project it belongs to. Starting one is admin_delegate; finish it here once the result is there.',
  parameters: obj({
    action: oneOf(["list", "add", "park", "finish", "forget"]),
    text: opt(str({ description: "add, park: what it is, in a sentence." })),
    id: opt(str({ description: "The item's id, as [task:id]." })),
    project: opt(
      str({
        description: "add, park: the project's id or name, if it has one.",
      }),
    ),
    conversation: opt(
      int({
        description:
          "add, park: the conversation it came up in, when it is not this one.",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const { tasks } = ops.host.env;
    if (args.action === "list") {
      const { items } = tasks.state();
      const of = (kind: TaskItem["kind"]) =>
        items
          .filter((item) => item.kind === kind)
          .map((item) => `- ${show(w, item)}`)
          .join("\n") || "- none";
      return `Tasks:\n${of("task")}\nParked ideas:\n${of("idea")}`;
    }
    const id = args.id?.trim().replace(/^\[?task:|\]$/g, "");
    if (args.action === "finish")
      return `Done: ${(await tasks.change(need(id, "the item's id"), { done: true })).text}`;
    if (args.action === "forget") {
      const { text } = tasks.get(need(id, "the item's id"));
      await tasks.remove(need(id, "the item's id"));
      return `Forgotten: ${text}`;
    }
    const kind = args.action === "park" ? "idea" : "task";
    if (id !== undefined)
      return show(
        w,
        await tasks.change(id, { kind, ...given({ text: args.text }) }),
      );
    const text = (args.text ?? "").trim();
    if (text === "") throw new Error("Say what it is, or give an item's id.");
    if (text.length > 500) throw new Error("Say it in one sentence.");
    return show(
      w,
      await tasks.add({
        kind,
        text,
        conversationId: args.conversation ?? w.caller,
        ...(args.project === undefined
          ? {}
          : { projectId: projectFor(w, args.project).id }),
      }),
    );
  },
});
