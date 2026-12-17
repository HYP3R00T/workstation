// Optional built-in extensions: tool groups that ship with Core but are not part of its kernel. Each has a manifest
// (who it is for, where its code is) and a group factory, and is loaded through the same door that outside extensions
// will use. The kernel keeps only what needs the host: the coding tools, `ask_human`, and the subagent tools. The
// design note is docs/discovery/engine-seam-and-layers.md.
import { fileURLToPath } from "node:url";
import type { ToolGroupEntry } from "../tools/catalog.ts";
import { adminGroup } from "./admin/admin.ts";
import { delegateGroup } from "./delegate/tool.ts";
import { scheduleGroup } from "./schedule/tool.ts";
import { webGroup } from "./web/tool.ts";

export type BuiltinManifest = {
  /** The tool group's ID. */
  id: string;
  name: string;
  description: string;
  /** Who is offered its tools: everyone, by the usual switches, or only coordinators, which no switch changes. */
  audience: "everyone" | "coordinators";
  /** The file its tools are written in, for Preferences to show. */
  file: string;
  group: () => ToolGroupEntry;
};

const here = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

export const BUILTINS: readonly BuiltinManifest[] = [
  {
    id: "delegate",
    name: "Other agents",
    description:
      "Hands a task to a coding agent installed on this machine and returns its answer.",
    audience: "everyone",
    file: here("./delegate/tool.ts"),
    group: delegateGroup,
  },
  {
    id: "admin",
    name: "Workstation admin",
    description:
      "Lets a coordinator change the running Workstation: conversations, projects and sections.",
    audience: "coordinators",
    file: here("./admin/admin.ts"),
    group: adminGroup,
  },
  {
    id: "schedule",
    name: "Schedules",
    description:
      "Lets an agent send a prompt later or on a repeat; the owner manages them on the Schedules page.",
    audience: "everyone",
    file: here("./schedule/tool.ts"),
    group: scheduleGroup,
  },
  {
    id: "web",
    name: "Web",
    description:
      "Lets an agent search the web and read pages as text. Off by default.",
    audience: "everyone",
    file: here("./web/tool.ts"),
    group: webGroup,
  },
];
