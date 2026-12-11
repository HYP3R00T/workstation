// Projects, their sections and which conversation belongs where, kept as one Durable document next to the
// conversations themselves, so creating a conversation and filing it are one commit. The design note is
// docs/discovery/projects-sections-and-coordinator.md.
import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { defineDoc, type JsonObject } from "@earendil-works/pi-durable";
import {
  type ConversationInfo,
  CoordinatorProfile,
  type FolderListing,
  type ModelRef,
  type Project,
  type Section,
} from "@workstation/protocol";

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

function projectOf(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): { project: Project | undefined; section: Section | undefined } {
  const section = state.sections.find(
    (item) => item.id === conversation?.sectionId,
  );
  const project = state.projects.find((item) => item.id === section?.projectId);
  return { project, section };
}

/** What every conversation is told about where it runs. */
const WORKSTATION =
  "You run inside Workstation, an app on the owner's own computer where they work with AI agents across their projects.";

/**
 * The coordinator's instructions: who it is, then the owner's own. The name comes first and is said twice, so it wins
 * over whatever name the model behind it was trained to give.
 */
export function coordinatorInstructions(profile: CoordinatorProfile): string {
  return [
    `You are ${profile.name}, the owner's coordinator. ${WORKSTATION} You sit above all their projects and help them decide what to work on and where.`,
    `Your name is ${profile.name}. Always call yourself ${profile.name}, never by another name or by the name of the model or company behind you.`,
    profile.instructions?.trim(),
  ]
    .filter((part): part is string => part !== undefined && part.length > 0)
    .join("\n\n");
}

/**
 * The instructions a conversation runs with: where it runs and which project and section it belongs to, its project's
 * folders, then the project's and section's own.
 */
export function instructionsFor(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): string {
  if (conversation !== undefined && conversation.id === state.coordinator)
    return coordinatorInstructions(state.profile);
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
  return [
    `${WORKSTATION} ${place}`,
    folders,
    project?.instructions,
    section?.instructions,
  ]
    .map((part) => part?.trim())
    .filter((part): part is string => part !== undefined && part.length > 0)
    .join("\n\n");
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
