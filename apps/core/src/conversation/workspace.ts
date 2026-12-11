// Projects, their sections and which conversation belongs where, kept as one Durable document next to the
// conversations themselves, so creating a conversation and filing it are one commit. The design note is
// docs/discovery/projects-sections-and-coordinator.md.
import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  type CompactionSettings,
  defineDoc,
  type JsonObject,
} from "@earendil-works/pi-durable";
import {
  type ConversationInfo,
  CoordinatorProfile,
  type FolderListing,
  type InstructionLayer,
  type ModelRef,
  type Project,
  type Section,
  type ToolRule,
} from "@workstation/protocol";
import type { PromptOverride } from "../prompts/registry.ts";

/** A conversation as stored: the protocol's, less what Core works out live. */
export type StoredConversation = Omit<
  ConversationInfo,
  "busy" | "model" | "thinkingLevel" | "thinkingLevels"
> & {
  /** Set once the owner named it, or it took its first message's words. */
  titled: boolean;
  /** Its own model and thinking level, copied from the default for new conversations when it was created. */
  model?: ModelRef;
  thinkingLevel?: string;
  /** Tools switched on or off for this conversation alone, over its project's and the defaults. */
  tools?: Record<string, boolean>;
  /** Skills switched on or off for this conversation alone, over its project's and the defaults. */
  skills?: Record<string, boolean>;
  /** Its own instructions, after its project's and section's. */
  instructions?: string;
};

export type WorkspaceState = {
  /** Unset until Core first opens the store. */
  coordinator: number | undefined;
  projects: Project[];
  sections: Section[];
  conversations: StoredConversation[];
  /** The model and thinking level new conversations start with, as the owner last chose them. */
  model: ModelRef | undefined;
  thinkingLevel: string | undefined;
  profile: CoordinatorProfile;
  /** Tools switched on or off for every conversation, over each tool's own default. */
  tools: Record<string, boolean> | undefined;
  /** The owner's instructions for every conversation, the coordinator's too. */
  instructions: string | undefined;
  /** The owner's own tool descriptions, by tool name. */
  toolDescriptions: Record<string, string> | undefined;
  /** The owner's rules over each tool's own, for the whole machine. */
  toolRules: Record<string, ToolRule> | undefined;
  /** Skills switched on or off for every conversation, over each skill's own default. */
  skills: Record<string, boolean> | undefined;
  /** Vendor skill folders the owner added, such as `~/.codex/skills`. */
  skillRoots: string[] | undefined;
  /** Skill folders the owner hid: listed and counted, not scanned. */
  hiddenSkillRoots: string[] | undefined;
  /** Skill folders the owner added by path. */
  customSkillRoots: string[] | undefined;
  /** The owner's replacements of Workstation's named texts, by ID (prompts/registry.ts). */
  prompts: Record<string, PromptOverride> | undefined;
};

export const DEFAULT_PROFILE: CoordinatorProfile = {
  name: "Coordinator",
  avatar: "Briar",
  color: "default",
};

/** A stored profile, kept only where it is still valid: earlier ones had an icon and a tone instead of an avatar. */
function profileFrom(stored: unknown): CoordinatorProfile {
  const parsed = CoordinatorProfile.partial().safeParse(stored ?? {});
  const fields = parsed.success ? parsed.data : {};
  const profile: CoordinatorProfile = { ...DEFAULT_PROFILE };
  if (fields.name !== undefined) profile.name = fields.name;
  if (fields.avatar !== undefined) profile.avatar = fields.avatar;
  if (fields.color !== undefined) profile.color = fields.color;
  if (fields.instructions !== undefined)
    profile.instructions = fields.instructions;
  return profile;
}

type StoredState = {
  coordinator: number | null;
  projects: Project[];
  sections: Section[];
  conversations: StoredConversation[];
  model: ModelRef | null;
  thinkingLevel: string | null;
  /** Absent in documents stored before 2026-12-10's change. */
  profile?: CoordinatorProfile;
  /** Absent in documents stored before 2026-12-11's change, and while no default was switched. */
  tools?: Record<string, boolean>;
  instructions?: string;
  toolDescriptions?: Record<string, string>;
  toolRules?: Record<string, ToolRule>;
  skills?: Record<string, boolean>;
  skillRoots?: string[];
  hiddenSkillRoots?: string[];
  customSkillRoots?: string[];
  prompts?: Record<string, PromptOverride>;
};

// Durable stores plain JSON; the shape above is checked by Core alone, which is its only writer.
export const WorkspaceDoc = defineDoc<JsonObject>({
  kind: "workstation.workspace",
  version: 1,
  scope: "session",
  initial: () => ({
    coordinator: null,
    projects: [],
    sections: [],
    conversations: [],
    model: null,
    thinkingLevel: null,
  }),
  // Small, and rewritten whole often enough: store every change as a full copy.
  checkpointWhen: () => true,
});

export function fromStored(json: Readonly<JsonObject>): WorkspaceState {
  const stored = json as unknown as StoredState;
  return {
    coordinator: stored.coordinator ?? undefined,
    // Projects stored before 2026-12-10's change had one `folder` and no icon.
    projects: stored.projects.map((project) => {
      const { folder, ...rest } = project as Project & { folder?: string };
      return {
        ...rest,
        icon: rest.icon ?? "folder",
        color: rest.color ?? "default",
        folders: rest.folders ?? (folder === undefined ? [] : [folder]),
      };
    }),
    sections: [...stored.sections],
    // Conversations stored before 2026-12-10's change all used the one shared model: each keeps it as its own.
    conversations: stored.conversations.map((conversation) => ({
      ...conversation,
      ...(conversation.model === undefined && stored.model !== null
        ? { model: stored.model }
        : {}),
      ...(conversation.thinkingLevel === undefined &&
      stored.thinkingLevel !== null
        ? { thinkingLevel: stored.thinkingLevel }
        : {}),
    })),
    model: stored.model ?? undefined,
    thinkingLevel: stored.thinkingLevel ?? undefined,
    profile: profileFrom(stored.profile),
    tools: stored.tools,
    instructions: stored.instructions,
    toolDescriptions: stored.toolDescriptions,
    toolRules: stored.toolRules,
    skills: stored.skills,
    skillRoots: stored.skillRoots,
    hiddenSkillRoots: stored.hiddenSkillRoots,
    customSkillRoots: stored.customSkillRoots,
    prompts: stored.prompts,
  };
}

export function toStored(state: WorkspaceState): JsonObject {
  // JSON has no undefined: a round trip drops absent optional fields.
  return JSON.parse(
    JSON.stringify({
      coordinator: state.coordinator ?? null,
      projects: state.projects,
      sections: state.sections,
      conversations: state.conversations,
      model: state.model ?? null,
      thinkingLevel: state.thinkingLevel ?? null,
      profile: state.profile,
      ...(state.tools === undefined ? {} : { tools: state.tools }),
      ...(state.instructions === undefined
        ? {}
        : { instructions: state.instructions }),
      ...(state.toolDescriptions === undefined
        ? {}
        : { toolDescriptions: state.toolDescriptions }),
      ...(state.toolRules === undefined ? {} : { toolRules: state.toolRules }),
      ...(state.skills === undefined ? {} : { skills: state.skills }),
      ...(state.skillRoots === undefined
        ? {}
        : { skillRoots: state.skillRoots }),
      ...(state.hiddenSkillRoots === undefined
        ? {}
        : { hiddenSkillRoots: state.hiddenSkillRoots }),
      ...(state.customSkillRoots === undefined
        ? {}
        : { customSkillRoots: state.customSkillRoots }),
      ...(state.prompts === undefined ? {} : { prompts: state.prompts }),
    } satisfies StoredState),
  ) as JsonObject;
}

/** A request Core refuses, with the status and message the browser gets. */
export class WorkspaceError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const newId = (): string => randomUUID();

export const GENERAL = "General";

/** Expands `~`, makes the path absolute and checks it is a folder Core can see. */
export async function checkFolder(folder: string): Promise<string> {
  const expanded =
    folder === "~" || folder.startsWith("~/")
      ? `${homedir()}${folder.slice(1)}`
      : folder;
  if (!isAbsolute(expanded)) {
    throw new WorkspaceError(
      400,
      "Give the folder's full path, such as ~/Projects/site.",
    );
  }
  const path = resolve(expanded);
  const found = await stat(path).catch(() => undefined);
  if (found === undefined)
    throw new WorkspaceError(400, `There is no folder at ${path}.`);
  if (!found.isDirectory())
    throw new WorkspaceError(400, `${path} is a file, not a folder.`);
  return path;
}

/** A first message's words as a title: one line, at most 60 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length <= 60 ? line : `${line.slice(0, 59).trimEnd()}…`;
}

export function projectOf(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): { project: Project | undefined; section: Section | undefined } {
  const section = state.sections.find(
    (item) => item.id === conversation?.sectionId,
  );
  const project = state.projects.find((item) => item.id === section?.projectId);
  return { project, section };
}

/**
 * A conversation's compaction choices over the machine's: its project's, then its own, field by field. Empty means
 * the machine's settings stand.
 */
export function compactionFor(
  project: Pick<Project, "autoCompaction" | "compaction"> | undefined,
  conversation: Pick<StoredConversation, "autoCompaction" | "compaction">,
): CompactionSettings {
  const defined = (values: object | undefined) =>
    Object.fromEntries(
      Object.entries(values ?? {}).filter((entry) => entry[1] !== undefined),
    );
  return {
    ...(project?.autoCompaction === undefined
      ? {}
      : { enabled: project.autoCompaction }),
    ...defined(project?.compaction),
    ...(conversation.autoCompaction === undefined
      ? {}
      : { enabled: conversation.autoCompaction }),
    ...defined(conversation.compaction),
  };
}

/** What every conversation is told about where it runs. */
export const WORKSTATION =
  "You run inside Workstation, an app on the owner's own computer where they work with AI agents across their projects.";

/** The coordinator's fixed part: who it is. The name comes first and is said twice, so it wins over whatever name the model behind it was trained to give. */
function coordinatorIdentity(profile: CoordinatorProfile): string {
  return [
    `You are ${profile.name}, the owner's coordinator. ${WORKSTATION} You sit above all their projects and help them decide what to work on and where.`,
    `Your name is ${profile.name}. Always call yourself ${profile.name}, never by another name or by the name of the model or company behind you.`,
  ].join("\n\n");
}

/** The coordinator's instructions without the ones every conversation gets: who it is, then the owner's own for it. */
export function coordinatorInstructions(profile: CoordinatorProfile): string {
  return joinLayers([
    { level: "workstation", text: coordinatorIdentity(profile) },
    { level: "coordinator", text: profile.instructions ?? "" },
  ]);
}

/**
 * The parts of a conversation's instructions, broadest first: Workstation's own (where it runs, its project and
 * folders), the owner's for every conversation, then the coordinator's, or the project's, section's and conversation's.
 * Every level the conversation has is listed, empty or not, so each can be edited.
 */
export function instructionLayers(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): InstructionLayer[] {
  const everyone: InstructionLayer = {
    level: "everyone",
    text: state.instructions ?? "",
  };
  if (conversation !== undefined && conversation.id === state.coordinator)
    return [
      { level: "workstation", text: coordinatorIdentity(state.profile) },
      everyone,
      { level: "coordinator", text: state.profile.instructions ?? "" },
    ];
  const { project, section } = projectOf(state, conversation);
  const place =
    project === undefined
      ? "This conversation belongs to no project."
      : `This conversation is in the project "${project.name}"${section === undefined ? "" : `, section "${section.name}"`}.`;
  const folders =
    project === undefined || project.folders.length === 0
      ? undefined
      : project.folders.length === 1
        ? `You work in the project's folder: ${project.folders[0]}`
        : `This project's folders:\n${project.folders.map((folder, index) => `- ${folder}${index === 0 ? " (you start here)" : ""}`).join("\n")}`;
  const layers: InstructionLayer[] = [
    {
      level: "workstation",
      text: [`${WORKSTATION} ${place}`, folders].filter(Boolean).join("\n\n"),
    },
    everyone,
  ];
  if (project !== undefined)
    layers.push({
      level: "project",
      id: project.id,
      name: project.name,
      text: project.instructions ?? "",
    });
  if (section !== undefined)
    layers.push({
      level: "section",
      id: section.id,
      name: section.name,
      text: section.instructions ?? "",
    });
  if (conversation !== undefined)
    layers.push({
      level: "conversation",
      id: String(conversation.id),
      text: conversation.instructions ?? "",
    });
  return layers;
}

function joinLayers(layers: readonly InstructionLayer[]): string {
  return layers
    .map((layer) => layer.text.trim())
    .filter((text) => text.length > 0)
    .join("\n\n");
}

/** The instructions a conversation runs with: its layers, joined. */
export function instructionsFor(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): string {
  return joinLayers(instructionLayers(state, conversation));
}

/** The folder a conversation starts in: its project's first. */
export function folderFor(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): string | undefined {
  return projectOf(state, conversation).project?.folders[0];
}

/** Checks every folder, and drops repeats. */
export async function checkFolders(
  folders: readonly string[],
): Promise<string[]> {
  const checked: string[] = [];
  for (const folder of folders) {
    const path = await checkFolder(folder);
    if (!checked.includes(path)) checked.push(path);
  }
  return checked;
}

/** The folders inside one folder, and with `withFiles` its files, for the pickers. Hidden ones only with `hidden`. */
export async function listFolders(
  path: string | undefined,
  withFiles = false,
  hidden = false,
): Promise<FolderListing> {
  const shown = (name: string) => hidden || !name.startsWith(".");
  const home = homedir();
  const folder =
    path === undefined || path.trim() === "" ? home : await checkFolder(path);
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => {
    throw new WorkspaceError(403, `Core cannot read ${folder}.`);
  });
  const folders = entries
    .filter(
      (entry) =>
        shown(entry.name) && (entry.isDirectory() || entry.isSymbolicLink()),
    )
    .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }));
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
      numeric: true,
    });
  // A link counts only when it leads to a folder.
  const real = [];
  for (const item of folders) {
    const found = await stat(item.path).catch(() => undefined);
    if (found?.isDirectory() === true) real.push(item);
  }
  real.sort(byName);
  const files = withFiles
    ? entries
        .filter((entry) => shown(entry.name) && entry.isFile())
        .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }))
        .sort(byName)
    : undefined;
  const parent = dirname(folder);
  return {
    path: folder,
    ...(parent === folder ? {} : { parent }),
    home,
    folders: real,
    ...(files === undefined ? {} : { files }),
  };
}
