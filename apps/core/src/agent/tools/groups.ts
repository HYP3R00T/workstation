// Which tools Core offers agents: every built-in group is made here. How they are switched on and off is in catalog.ts.

import { maskSecrets } from "../../base/secrets/store.ts";
import { Pages } from "../../computer/machine/pages.ts";
import type { CodemodeSandboxBase } from "../../models/engine/codemode-sandbox.ts";
import type { Extension } from "../../models/engine/durable.ts";
import { createCodemodeExtension } from "../../models/engine/durable-codemode.ts";
import { createFitImagesExtension } from "../../models/engine/durable-images-fit.ts";
import {
  createEditTool,
  createWriteTool,
  type ImageProcessor,
} from "../../models/engine/durable-tools.ts";
import {
  IN_ORDER,
  type ToolGroupEntry,
} from "../../models/engine/tool-group.ts";
import { BUILTINS } from "../builtins/index.ts";
import { agentsGroup } from "./agent/tool.ts";
import { askGroup } from "./ask.ts";
import { ToolCatalog } from "./catalog.ts";
import { Commands } from "./command/process.ts";
import { commandTask } from "./command/task.ts";
import { commandsGroup } from "./command/tool.ts";
import { madeGroup } from "./made/service.ts";
import { createSecretsExtension } from "./mask-secrets.ts";
import { readTool } from "./read.ts";
import { waitGroup } from "./wait/tool.ts";
import { Waits } from "./wait/waits.ts";

/**
 * Files and commands, on Durable's own `read`, `write`, `edit` and `bash`. They run in the conversation's folder, and
 * are on wherever a conversation has one: a tool that is switched on is allowed, and the agent asks with `ask_human`
 * where a decision is the owner's. The defaults, a project or a conversation can switch them off.
 */
function folderGroups(images: ImageProcessor | undefined): ToolGroupEntry[] {
  const read = readTool(images);
  const write = { ...createWriteTool(), ...IN_ORDER };
  const edit = { ...createEditTool(), ...IN_ORDER };
  return [
    {
      id: "files",
      name: "Files",
      description: "Read and change files in the project's folder.",
      kind: "builtin",
      needsFolder: true,
      tools: [
        {
          name: read.name,
          label: "Read",
          description: "Read a file: text, an image, a PDF or an Office file.",
          enabledByDefault: true,
        },
        {
          name: write.name,
          label: "Write",
          description: "Create or replace a file.",
          enabledByDefault: true,
        },
        {
          name: edit.name,
          label: "Edit",
          description: "Change parts of a file.",
          enabledByDefault: true,
        },
      ],
      changes: { [write.name]: "path", [edit.name]: "path" },
      extension: {
        name: "workstation-files",
        tools: [read, write, edit],
      },
      registrations: [read, write, edit],
    },
  ];
}

/**
 * Durable's code mode: a script that calls the conversation's tools in a QuickJS sandbox. It is how an agent does one
 * thing to many items (a decision on each of a hundred issues) without a model round for each.
 */
function codeModeGroup(
  sandbox: CodemodeSandboxBase | undefined,
): ToolGroupEntry[] {
  const groups: ToolGroupEntry[] = [];
  if (sandbox !== undefined) {
    const codemode = createCodemodeExtension({ sandbox });
    const codemodeTools = codemode.tools ?? [];
    const names = new Set(codemodeTools.map((tool) => tool.name));
    groups.push({
      id: "codemode",
      name: "Code mode",
      description:
        "Write a script that calls the other tools, so only its result reaches the model.",
      kind: "builtin",
      needsFolder: false,
      // Only `codemode` itself is shown and switched: the rest are helpers its scripts call, on with it.
      tools: codemodeTools
        .filter((tool) => tool.callers?.includes("model") ?? true)
        .map((tool) => ({
          name: tool.name,
          label: "Run a script",
          description: "Run JavaScript that calls this conversation's tools.",
          enabledByDefault: true,
          card: {
            use: "Many tool calls whose results you only need in short.",
            avoid: "One or two calls.",
            with: ["decide", "read"],
          },
        })),
      extension: {
        ...codemode,
        // The section that lists the tools scripts can call, only where the code mode tool is switched on.
        sections: (codemode.sections ?? []).map((section) => ({
          ...section,
          render: (input, context) =>
            input.agent.tools.some((tool) => names.has(tool.name))
              ? section.render(input, context)
              : undefined,
        })),
      },
      registrations: codemodeTools,
    });
  }
  return groups;
}

type CatalogOptions = {
  /** Prepares images: `read` shrinks and converts them, and other tools' images are fitted to the model. */
  images?: ImageProcessor;
  /** Extensions with no tools of their own, such as the skills prompt sections. */
  support?: readonly Extension[];
  /** Runs code mode's scripts; without one there is no code mode. */
  codemode?: CodemodeSandboxBase;
  /** The owner's secrets by name: a conversation's are put in its shell's environment, and all are masked in every tool result. */
  secrets?: {
    values: (conversationId: number) => Readonly<Record<string, string>>;
    all: () => Readonly<Record<string, string>>;
  };
  /** Runs the background commands; one with a temporary folder unless given. */
  commands?: Commands;
  /** A shorter-output form of a shell command (rtk), or undefined to run it as it is. */
  shorten?: (command: string) => Promise<string | undefined>;
};

/** The built-in groups (with `ask_human`, see ask.ts), then `extra` (the stub model's test tool). */
export function createToolCatalog(
  extra: readonly ToolGroupEntry[] = [],
  options: CatalogOptions = {},
) {
  const commands = options.commands ?? new Commands();
  const waiting = new Waits();
  const pages = new Pages();
  const running = {
    env: (id: number) => options.secrets?.values(id) ?? {},
    mask: (text: string) => maskSecrets(text, options.secrets?.all() ?? {}),
    told: (id: number) => waiting.messageCame(id),
    shorten: options.shorten,
  };
  const command = commandTask(commands, running);
  return new ToolCatalog(
    [
      ...folderGroups(options.images),
      commandsGroup(commands, running, command),
      waitGroup(waiting, commands),
      askGroup(),
      agentsGroup(),
      ...BUILTINS.map((builtin) => builtin.group({ pages, command })),
      ...codeModeGroup(options.codemode),
      madeGroup(),
      ...extra,
    ],
    [
      ...(options.images === undefined
        ? []
        : [createFitImagesExtension(options.images)]),
      ...(options.support ?? []),
      // Last, so it sees every result as the model will.
      ...(options.secrets === undefined
        ? []
        : [createSecretsExtension(options.secrets.all)]),
    ],
    commands,
    waiting,
    pages,
  );
}
