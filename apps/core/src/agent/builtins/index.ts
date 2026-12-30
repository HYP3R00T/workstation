// Optional built-in extensions: tool groups that ship with Core but are not part of its kernel. Each has a manifest
// (who it is for, where its code is) and a group factory, and is loaded through the same door that outside extensions
// will use. The kernel keeps only what needs the host: the coding tools, `ask_human`, and the `agent` tool. The design note is
// docs/develop/core-and-protocol.md.
import { fileURLToPath } from "node:url";
import type { Pages } from "../../computer/machine/pages.ts";
import type { ToolGroupEntry } from "../../models/engine/tool-group.ts";
import type { CommandTask } from "../tools/command/task.ts";
import { abilitiesGroup } from "./abilities/tool.ts";
import { adminGroup } from "./admin/admin.ts";
import { afreshGroup } from "./afresh/tool.ts";
import { artifactsGroup } from "./artifacts/tool.ts";
import { browserGroup } from "./browser/tool.ts";
import { cardsGroup } from "./cards/tool.ts";
import { changeGroup } from "./change/tool.ts";
import { computersGroup } from "./computers/tool.ts";
import { makeGroup } from "./make/tool.ts";
import { filmingGroup, hearingGroup, speakingGroup } from "./media/tool.ts";
import { decisionsGroup, imagesGroup, modelsGroup } from "./models/tool.ts";
import { otherProgramsGroup } from "./other-programs/tool.ts";
import { scheduleGroup } from "./schedule/tool.ts";
import { searchGroup } from "./search/tool.ts";
import { studiosGroup } from "./studios/tool.ts";
import { traceGroup } from "./trace/tool.ts";
import { webGroup } from "./web/tool.ts";
import { widgetsGroup } from "./widgets/tool.ts";

type BuiltinManifest = {
  /** The tool group's ID. */
  id: string;
  name: string;
  description: string;
  /** The file its tools are written in, for Preferences to show. */
  file: string;
  group: (core: { pages: Pages; command: CommandTask }) => ToolGroupEntry;
};

const here = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

export const BUILTINS: readonly BuiltinManifest[] = [
  {
    id: "abilities",
    name: "Abilities",
    description: "Lets an agent find which tool, skill or studio fits a job.",
    file: here("./abilities/tool.ts"),
    group: abilitiesGroup,
  },
  {
    id: "admin",
    name: "Workstation admin",
    description:
      "Lets a coordinator change the running Workstation: conversations, projects and sections.",
    file: here("./admin/admin.ts"),
    group: adminGroup,
  },
  {
    id: "schedule",
    name: "Schedules",
    description:
      "Lets an agent send a prompt later or on a repeat; the owner manages them on the Schedules page.",
    file: here("./schedule/tool.ts"),
    group: scheduleGroup,
  },
  {
    id: "studios",
    name: "Studios",
    description:
      "Lets an agent make a studio, switch studios on and off, and read their errors.",
    file: here("./studios/tool.ts"),
    group: studiosGroup,
  },
  {
    id: "widgets",
    name: "Widgets",
    description:
      "Lets an agent make widgets, keep their data up to date and put them on Home, a project's page or in the chat.",
    file: here("./widgets/tool.ts"),
    group: widgetsGroup,
  },
  {
    id: "make",
    name: "Make",
    description:
      "Lets an agent make skills, personas, tools and hooks, as files you can edit, and ask you to switch a hook on or off.",
    file: here("./make/tool.ts"),
    group: makeGroup,
  },
  {
    id: "trace",
    name: "Looking back",
    description:
      "Lets an agent see what a run did, step by step, and what failed lately.",
    file: here("./trace/tool.ts"),
    group: traceGroup,
  },
  {
    id: "search",
    name: "Past conversations",
    description:
      "Lets an agent search what was said in its project's earlier conversations.",
    file: here("./search/tool.ts"),
    group: searchGroup,
  },
  {
    id: "other-programs",
    name: "Other programs",
    description:
      "Lets an agent read what you said in Codex, Claude Code and other programs, after your yes.",
    file: here("./other-programs/tool.ts"),
    group: otherProgramsGroup,
  },
  {
    id: "afresh",
    name: "Fresh start",
    description: "Lets an agent clear a long context and go on from a note.",
    file: here("./afresh/tool.ts"),
    group: afreshGroup,
  },
  {
    id: "change",
    name: "Other folders",
    description:
      "Lets an agent ask you before it changes a file that is in no project.",
    file: here("./change/tool.ts"),
    group: changeGroup,
  },
  {
    id: "web",
    name: "Web",
    description: "Lets an agent search the web and read pages as text.",
    file: here("./web/tool.ts"),
    group: webGroup,
  },
  {
    id: "cards",
    name: "Cards",
    description:
      "Lets an agent show a table, a chart, a list to tick, buttons or a small page in the chat.",
    file: here("./cards/tool.ts"),
    group: cardsGroup,
  },
  {
    id: "artifacts",
    name: "Artifacts",
    description:
      "Lets an agent show you a page to look at and talk about, such as a mock-up, outside your project.",
    file: here("./artifacts/tool.ts"),
    group: artifactsGroup,
  },
  {
    id: "browser",
    name: "Browser",
    description:
      "Lets an agent use web pages in a separate browser with an empty profile.",
    file: here("./browser/tool.ts"),
    group: browserGroup,
  },
  {
    id: "models",
    name: "Models",
    description:
      "Lets an agent see which chat, image and decision models it can use.",
    file: here("./models/tool.ts"),
    group: modelsGroup,
  },
  {
    id: "images",
    name: "Images",
    description:
      "Lets an agent draw pictures with an image model, once an account that has one is connected.",
    file: here("./models/tool.ts"),
    group: imagesGroup,
  },
  {
    id: "hearing",
    name: "Speech to text",
    description:
      "Lets an agent write down what is said in a recording, once you added an engine for it.",
    file: here("./media/tool.ts"),
    group: hearingGroup,
  },
  {
    id: "speaking",
    name: "Text to speech",
    description:
      "Lets an agent read a text aloud into a file, once you added an engine for it.",
    file: here("./media/tool.ts"),
    group: speakingGroup,
  },
  {
    id: "filming",
    name: "Video",
    description:
      "Lets an agent make short clips, once an add-on that does is picked. Each one asks you first, with its cost.",
    file: here("./media/film.ts"),
    group: filmingGroup,
  },
  {
    id: "computers",
    name: "Other computers",
    description:
      "Lets an agent run a heavy command on another computer of yours, once you added one.",
    file: here("./computers/tool.ts"),
    group: computersGroup,
  },
  {
    id: "decisions",
    name: "Decisions",
    description:
      "Lets an agent ask a decision model typed questions, once an account that has one is connected.",
    file: here("./models/tool.ts"),
    group: decisionsGroup,
  },
];
