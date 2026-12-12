// The tools Core offers agents, in groups the owner switches on and off by the defaults, a project or one
// conversation. Durable holds the code: each group is one extension in its registry, and a conversation's switches
// become its agent's `tools` list. The design note is docs/discovery/tools-and-configuration.md.

import type { CodemodeSandboxBase } from "@earendil-works/pi-codemode";
import {
  defineExtension,
  type Extension,
  type Registry,
  section,
  type ToolRegistration,
  wrapTool,
} from "@earendil-works/pi-durable";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { createFitImagesExtension } from "@earendil-works/pi-durable/images/fit";
import { createToolSearchExtension } from "@earendil-works/pi-durable/tool-search";
import {
  createBashTool,
  createEditTool,
  createReadTool,
  createWriteTool,
  type ImageProcessor,
} from "@earendil-works/pi-durable/tools";
import type {
  ToolGroup,
  ToolRule,
  ToolSource,
  ToolState,
} from "@workstation/protocol";
import { delegateGroup } from "../delegate/tool.ts";
import { adminGroup } from "./admin.ts";
import { askGroup } from "./ask.ts";
import { LIST_TOOL, listTool, SEARCH_TOOL, searchTool } from "./browse.ts";
import { type CheckLookup, createChecksExtension } from "./checks.ts";
import { reminderGroup } from "./reminders.ts";
import { createReviewExtension } from "./review.ts";
import { subagentGroup } from "./subagent.ts";

/** A group with its code. Later an "agent" group wraps another agent installed on the machine; see the design note. */
export type ToolGroupEntry = ToolGroup & {
  extension: Extension;
  registrations: readonly ToolRegistration[];
};

/** Tool switches by tool name, one level of them. */
export type ToolSwitches = Readonly<Record<string, boolean>>;

/** The levels a conversation's switches come from, lowest first. */
export type ToolLevels = {
  defaults?: ToolSwitches | undefined;
  project?: ToolSwitches | undefined;
  conversation?: ToolSwitches | undefined;
};

export class ToolCatalog {
  readonly groups: readonly ToolGroupEntry[];
  /** Extensions with no tools of their own, such as hooks every tool result passes through. */
  readonly support: readonly Extension[];
  readonly #byName = new Map<string, ToolGroupEntry>();

  constructor(
    groups: readonly ToolGroupEntry[],
    support: readonly Extension[] = [],
  ) {
    this.groups = groups;
    this.support = support;
    for (const group of groups)
      for (const tool of group.tools) this.#byName.set(tool.name, group);
  }

  install(registry: Registry): void {
    for (const group of this.groups) registry.install(group.extension);
    for (const extension of this.support) registry.install(extension);
    registry.install(this.#descriptionsExtension());
    registry.install(this.#switchedOffExtension());
  }

  /**
   * Tells the model which tools exist but are not offered here, so it says what it needs instead of pretending to use
   * them or asking the person to confirm something it cannot do. Helpers of a group (code mode's) are left out.
   */
  #switchedOffExtension(): Extension {
    const listed = this.groups.flatMap((group) => group.tools);
    return defineExtension({
      name: "workstation-switched-off",
      sections: [
        section("tools_off", (input) => {
          const offered = new Set(input.agent.tools.map((tool) => tool.name));
          const off = listed.filter((tool) => !offered.has(tool.name));
          if (off.length === 0) return undefined;
          return [
            "These tools exist but are switched off in this conversation, so you cannot call them:",
            ...off.map((tool) => `- ${tool.name}: ${tool.description}`),
            "If the task needs one, say which and stop: the person can switch it on in the sidebar under Tools. Never claim to have run a tool you were not given.",
          ].join("\n");
        }),
      ],
    });
  }

  /** The owner's own descriptions, by tool name, over the tools' own. Read at every request, so a change applies to the next one. */
  descriptions: Readonly<Record<string, string>> = {};
  /** The owner's rules over each tool's own, by tool name. Read at every request, like the descriptions. */
  rules: Readonly<Record<string, ToolRule>> = {};
  /** Whether the owner's descriptions are used at all; read at every request. */
  descriptionsOn: () => boolean = () => true;

  /** A tool's own description, as its code gives it. */
  originalDescription(name: string): string | undefined {
    for (const group of this.groups)
      for (const tool of group.registrations)
        if (tool.name === name) return tool.description;
    return undefined;
  }

  /** Wraps every tool the model can be offered, so the description it is offered is the owner's when they set one. */
  #descriptionsExtension(): Extension {
    const wraps = this.groups.flatMap((group) =>
      group.registrations
        .filter((tool) => this.#byName.has(tool.name))
        .map((tool) =>
          wrapTool(tool, (base) => {
            const own = this.descriptionsOn()
              ? this.descriptions[base.name]
              : undefined;
            return withRule(
              own === undefined ? base : { ...base, description: own },
              this.rules[base.name],
            );
          }),
        ),
    );
    return { name: "workstation-tool-descriptions", wraps };
  }

  has(name: string): boolean {
    return this.#byName.has(name);
  }

  /** Each tool's switch, and the level that set it. A conversation's own wins, then its project's, then the defaults. */
  resolve(
    levels: ToolLevels,
    hasFolder: boolean,
  ): (Omit<ToolGroup, "tools"> & { tools: ToolState[] })[] {
    return this.groups.map(({ extension, registrations, ...group }) => ({
      ...group,
      tools: group.tools.map((tool) => {
        let enabled = tool.enabledByDefault;
        let source: ToolSource = "tool";
        for (const [level, switches] of [
          ["defaults", levels.defaults],
          ["project", levels.project],
          ["conversation", levels.conversation],
        ] as const) {
          const value = switches?.[tool.name];
          if (value !== undefined) {
            enabled = value;
            source = level;
          }
        }
        return {
          ...tool,
          enabled,
          source,
          ...(group.needsFolder && !hasFolder
            ? { unavailable: "Needs a project folder" }
            : {}),
        };
      }),
    }));
  }

  /** The tools a conversation's agent gets: switched on and able to run there, in catalog order. */
  enabled(levels: ToolLevels, hasFolder: boolean): ToolRegistration[] {
    const names = new Set(
      this.resolve(levels, hasFolder).flatMap((group) =>
        group.tools
          .filter((tool) => tool.enabled && tool.unavailable === undefined)
          .map((tool) => tool.name),
      ),
    );
    // A registration the group does not list is a helper only its other tools call (code mode's `models.*`): it is
    // on whenever one of the group's listed tools is.
    return this.groups.flatMap((group) => {
      const listed = new Set(group.tools.map((tool) => tool.name));
      const groupOn = group.tools.some((tool) => names.has(tool.name));
      return group.registrations.filter((tool) =>
        listed.has(tool.name) ? names.has(tool.name) : groupOn,
      );
    });
  }
}

/** A tool's own rules, as its registration sets them. */
export function rulesOf(tool: ToolRegistration): ToolRule {
  return JSON.parse(
    JSON.stringify({
      replay: tool.replay,
      executionMode: tool.executionMode,
      maxBytes: tool.outputLimits?.maxBytes,
      maxLines: tool.outputLimits?.maxLines,
      retain: tool.outputLimits?.retain,
      deferred: tool.deferred,
    }),
  ) as ToolRule;
}

/** A registration with the owner's rule over its own, field by field. */
export function withRule(
  tool: ToolRegistration,
  rule: ToolRule | undefined,
): ToolRegistration {
  if (rule === undefined) return tool;
  const { deferred: _deferred, ...rest } = tool;
  const deferred = rule.deferred ?? tool.deferred === true;
  const limits = {
    ...tool.outputLimits,
    ...(rule.maxBytes === undefined ? {} : { maxBytes: rule.maxBytes }),
    ...(rule.maxLines === undefined ? {} : { maxLines: rule.maxLines }),
    ...(rule.retain === undefined ? {} : { retain: rule.retain }),
  };
  return {
    ...rest,
    ...(rule.replay === undefined
      ? tool.replay === undefined
        ? {}
        : { replay: tool.replay }
      : { replay: rule.replay }),
    ...(rule.executionMode === undefined
      ? {}
      : { executionMode: rule.executionMode }),
    ...(Object.keys(limits).length === 0 ? {} : { outputLimits: limits }),
    ...(deferred ? { deferred: true as const } : {}),
  };
}

/** Applies a change: `null` removes a tool's switch at this level, so the level below decides again. */
export function applySwitches(
  current: ToolSwitches | undefined,
  change: Readonly<Record<string, boolean | null>>,
): Record<string, boolean> | undefined {
  const next: Record<string, boolean> = { ...current };
  for (const [name, value] of Object.entries(change)) {
    if (value === null) delete next[name];
    else next[name] = value;
  }
  return Object.keys(next).length === 0 ? undefined : next;
}

/**
 * Files and commands, on Durable's own `read`, `write`, `edit` and `bash`. They run in the conversation's folder.
 * Every one starts off: until approvals exist nothing asks before a tool runs, and `read` can reach any file the owner
 * can, so the owner switches them on where they want them.
 */
function folderGroups(images: ImageProcessor | undefined): ToolGroupEntry[] {
  const read = createReadTool(images === undefined ? {} : { images });
  const write = createWriteTool();
  const edit = createEditTool();
  const bash = createBashTool();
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
          description: "Read a file or an image.",
          enabledByDefault: false,
        },
        {
          name: LIST_TOOL,
          label: "List",
          description: "List a folder's files, read-only.",
          enabledByDefault: false,
        },
        {
          name: SEARCH_TOOL,
          label: "Search",
          description: "Search files' text, read-only.",
          enabledByDefault: false,
        },
        {
          name: write.name,
          label: "Write",
          description: "Create or replace a file.",
          enabledByDefault: false,
        },
        {
          name: edit.name,
          label: "Edit",
          description: "Change parts of a file.",
          enabledByDefault: false,
        },
      ],
      extension: {
        name: "workstation-files",
        tools: [read, write, edit, listTool, searchTool],
      },
      registrations: [read, write, edit, listTool, searchTool],
    },
    {
      id: "commands",
      name: "Commands",
      description: "Run shell commands in the project's folder.",
      kind: "builtin",
      needsFolder: true,
      tools: [
        {
          name: bash.name,
          label: "Shell",
          description: "Run a command and read its output.",
          enabledByDefault: false,
        },
      ],
      extension: { name: "workstation-commands", tools: [bash] },
      registrations: [bash],
    },
  ];
}

/**
 * Durable's tools that work on other tools: `tool_search`, which finds and loads tools marked deferred, and
 * `codemode`, which runs a script that calls the conversation's tools in a QuickJS sandbox. Both start off.
 */
function durableGroups(
  sandbox: CodemodeSandboxBase | undefined,
): ToolGroupEntry[] {
  const groups: ToolGroupEntry[] = [];
  const search = createToolSearchExtension();
  const searchTools = search.tools ?? [];
  groups.push({
    id: "tool-search",
    name: "Tool search",
    description: "Find and load tools kept out of the prompt until needed.",
    kind: "builtin",
    needsFolder: false,
    tools: searchTools.map((tool) => ({
      name: tool.name,
      label: "Search tools",
      description: "Search the tools not offered yet, and load the matches.",
      enabledByDefault: false,
    })),
    extension: search,
    registrations: searchTools,
  });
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
          enabledByDefault: false,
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

export type CatalogOptions = {
  /** Prepares images: `read` shrinks and converts them, and other tools' images are fitted to the model. */
  images?: ImageProcessor;
  /** Runs code mode's scripts; without one there is no code mode. */
  codemode?: CodemodeSandboxBase;
  /** Each conversation's check command after edits (checks.ts); without it, no checks run. */
  checks?: CheckLookup;
  /** Whether a conversation's answers are reviewed once before they stand (review.ts). */
  review?: (conversationId: number) => boolean;
};

/** The built-in groups (with `ask_human`, see ask.ts), then `extra` (the stub model's test tool). */
export function createToolCatalog(
  extra: readonly ToolGroupEntry[] = [],
  options: CatalogOptions = {},
) {
  return new ToolCatalog(
    [
      ...folderGroups(options.images),
      askGroup(),
      subagentGroup(),
      delegateGroup(),
      adminGroup(),
      reminderGroup(),
      ...durableGroups(options.codemode),
      ...extra,
    ],
    [
      ...(options.images === undefined
        ? []
        : [createFitImagesExtension(options.images)]),
      ...(options.checks === undefined
        ? []
        : [createChecksExtension(options.checks)]),
      ...(options.review === undefined
        ? []
        : [createReviewExtension(options.review)]),
    ],
  );
}
