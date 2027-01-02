// Projects, their sections and which conversation belongs where, kept as one Durable document next to the
// conversations themselves, so creating a conversation and filing it are one commit. The design note is
// docs/develop/athena-and-projects.md.

import { randomUUID } from "node:crypto";
import type {
  AskQuestion,
  ConversationInfo,
  CoordinatorProfile,
  InboxItem,
  MemoryNote,
  ModelRef,
  Personalization,
  Project,
  Proposal,
  QuestionInfo,
  Section,
  WorkItem,
} from "@workstation/protocol";
import { PROFILES, type Profile } from "../../agent/profiles/profiles.ts";
import {
  type CompactionSettings,
  defineDoc,
  type JsonObject,
} from "../../models/engine/durable.ts";
import type { ModelOptionValues } from "../../models/providers/provider-options.ts";
import type { StudioAnswer } from "../coordinators/briefing.ts";

/** A conversation as stored: the protocol's, less what Core works out live. */
export type StoredConversation = Omit<
  ConversationInfo,
  | "busy"
  | "busySince"
  | "waiting"
  | "queued"
  | "parked"
  | "failure"
  | "stopped"
  | "lastAnswer"
  | "account"
  | "model"
  | "thinkingLevel"
  | "thinkingLevels"
> & {
  /** Set once the owner named it, or it took its first message's words. */
  titled: boolean;
  /** Its own model and thinking level, copied from the default for new conversations when it was created. */
  model?: ModelRef;
  thinkingLevel?: string;
  /** The account the owner chose for it alone, by provider: another model's provider has its own. */
  accounts?: Record<string, string>;
  /** Tools switched on or off for this conversation alone, over its project's and the defaults. */
  tools?: Record<string, boolean>;
  /** Skills switched on or off for this conversation alone, over its project's and the defaults. */
  skills?: Record<string, boolean>;
  /** Agents switched on or off for this conversation alone, over its project's and the defaults. */
  agents?: Record<string, boolean>;
  /** Hooks switched on or off for this conversation alone, over its project's and the defaults. */
  hooks?: Record<string, boolean>;
  /** Its own instructions, after its project's and section's. */
  instructions?: string;
  /** Files and folders the owner let its agent change besides the usual ones, and until when (places.ts). */
  mayChange?: { path: string; until: number }[];
  /** The owner has seen that its last run failed: it no longer needs them. Cleared when it runs again. */
  failureSeen?: boolean;
  /** The agent file a worker was started from: the only tools it leaves it, and those it never has. */
  file?: { tools?: string[]; disallowedTools?: string[] };
  /** A studio opened it or wrote in it; and how its last answer ended (workers/studio-work.ts). */
  ofStudio?: { answer?: StudioAnswer };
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
  /** The model picker's Fast switch and answer length new conversations start with, as the owner last chose them. */
  modelOptions: ModelOptionValues | undefined;
  profile: CoordinatorProfile;
  /** Tools switched on or off for every conversation, over each tool's own default. */
  tools: Record<string, boolean> | undefined;
  /** Skills switched on or off for every conversation, over each skill's own default. */
  skills: Record<string, boolean> | undefined;
  /** Agents switched on or off for every conversation, over each agent's own default. */
  agents: Record<string, boolean> | undefined;
  /** Hooks switched off, or on again, everywhere, by name. Each also needs the owner's yes to its file. */
  hooks?: Record<string, boolean> | undefined;
  /** Vendor skill folders the owner added, such as `~/.codex/skills`. */
  skillRoots: string[] | undefined;
  /** Skill folders the owner hid: listed and counted, not scanned. */
  hiddenSkillRoots: string[] | undefined;
  /** Skill folders the owner added by path. */
  customSkillRoots: string[] | undefined;
  /** Folders the global coordinator works in: its file and shell tools start in the first, and it may create project folders in any. */
  workspaceFolders: string[] | undefined;
  /** Built-in skill folders the owner removed from the list; Restore clears this. */
  removedSkillRoots: string[] | undefined;
  /** Built-in agent folders the owner removed from the list; Restore clears this. */
  removedAgentRoots: string[] | undefined;
  /** The agent new conversations start as, by name; a project's own choice wins. */
  startAs?: string | undefined;
  /** Agent folders the owner added by path, read after the built-in ones. */
  customAgentRoots: string[] | undefined;
  /** Agent folders the owner switched off: listed and counted, not scanned. */
  hiddenAgentRoots: string[] | undefined;
  /** What arrived without the owner asking, newest first, with each item's key against repeats. */
  inbox: StoredInboxItem[] | undefined;
  /** What the coordinators remember, oldest first: Core's copy of each project's notes file. */
  notes?: MemoryNote[] | undefined;
  /** What agents call the owner. */
  personalization?: Personalization | undefined;
  /** Questions for the owner: every waiting one, with its saved state, and the newest resolved ones. */
  questions?: StoredQuestion[] | undefined;
  /** The work ledger (work.ts): open rows, then the newest finished. */
  work?: WorkItem[] | undefined;
  /** Changes agents proposed for the owner to approve (proposals.ts). */
  proposals?: Proposal[] | undefined;
  /** The offer to keep versions of the owner's folder was made; it is made once. */
  versionsOffered?: boolean | undefined;
  /** Every conversation and project has the model it runs on, whichever program that is (own-models.ts). */
  ownModels?: true | undefined;
  /** When the last memory review read up to. */
  reviewedAt?: number | undefined;
  /** When past work was last reviewed. */
  workReviewedAt?: number | undefined;
};

/**
 * A question as Core keeps it, by the conversation and call that ask it. What a view also needs (the project, where it
 * comes from, its state) is worked out from the workspace when it is published.
 */
export type StoredQuestion = {
  key: string;
  conversationId: number;
  callId: string;
  question: AskQuestion;
  /** The worker whose wait it answers, linked when the coordinator asked it for that worker. */
  worker?: { conversationId: number; anchor: number };
  handoff?: string;
  askedAt: number;
  /** Set aside with Answer later. */
  savedAt?: number;
  resolution?: QuestionInfo["resolution"];
  /** Held by Core: the asking call returned at once, and Core delivers the answer to `worker` itself. */
  detached?: boolean;
};

/** An inbox item as stored: with the key a repeated delivery (a task rerun after a crash) would carry again. */
export type StoredInboxItem = InboxItem & { key?: string };

export const DEFAULT_PROFILE: CoordinatorProfile = {
  name: "Coordinator",
  avatar: "Briar",
  color: "default",
};

/** The state as the document holds it: fields that are unset, or empty lists, are left out. */
type StoredState = Omit<
  WorkspaceState,
  "coordinator" | "model" | "thinkingLevel" | "profile"
> & {
  coordinator: number | null;
  model: ModelRef | null;
  thinkingLevel: string | null;
  /** Absent in a new store. */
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
    ...stored,
    coordinator: stored.coordinator ?? undefined,
    model: stored.model ?? undefined,
    thinkingLevel: stored.thinkingLevel ?? undefined,
    profile: { ...DEFAULT_PROFILE, ...stored.profile },
    // Until 2026-12-30 an agent was called a persona there.
    ...(stored.proposals === undefined
      ? {}
      : {
          proposals: stored.proposals.map((item) =>
            (item.edit?.kind as string | undefined) === "persona"
              ? ({
                  ...item,
                  edit: { ...item.edit, kind: "agent" },
                } as Proposal)
              : item,
          ),
        }),
  };
}

/** Writes the state into its document. A field that was unset leaves the document too, so it stays unset. */
export function store(doc: JsonObject, state: WorkspaceState): void {
  const filled = <T>(list: T[] | undefined) =>
    list?.length === 0 ? undefined : list;
  // JSON has no undefined: a round trip drops absent optional fields.
  const next = JSON.parse(
    JSON.stringify({
      ...state,
      coordinator: state.coordinator ?? null,
      model: state.model ?? null,
      thinkingLevel: state.thinkingLevel ?? null,
      questions: filled(state.questions),
      work: filled(state.work),
      proposals: filled(state.proposals),
    } satisfies StoredState),
  ) as JsonObject;
  for (const key of Object.keys(doc)) if (!(key in next)) delete doc[key];
  Object.assign(doc, next);
}

export const newId = (): string => randomUUID();

export const GENERAL = "General";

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

/**
 * The profile a conversation runs as, from where it stands: the conversation above every project is Athena, a
 * project's coordinator is a coordinator, and one another agent started is a worker. Any other has none: it is the
 * plain agent, or the agent the owner picked with `#name`. What each profile is told and which tools it has is in
 * its file (src/profiles), not here.
 */
export function profileOf(
  state: Pick<WorkspaceState, "coordinator">,
  conversation:
    | Pick<StoredConversation, "id" | "coordinatorOf" | "workerOf">
    | undefined,
): Profile | undefined {
  if (conversation === undefined) return undefined;
  if (conversation.workerOf !== undefined) return PROFILES.worker;
  if (conversation.id === state.coordinator) return PROFILES.athena;
  if (conversation.coordinatorOf !== undefined) return PROFILES.coordinator;
  return undefined;
}

/**
 * The conversation a child of `parent` would be before it exists: in the same place, started by it. Its profile is
 * the one its parent's profile names for its workers, which today is always the worker.
 */
export function workerDraft(parent: StoredConversation): StoredConversation {
  const {
    coordinatorOf: _coordinatorOf,
    instructions: _own,
    agent: _agent,
    sideOf: _sideOf,
    ...plain
  } = parent;
  return { ...plain, workerOf: parent.id };
}

/** The title the owner reads: a project's Lead made while it was called its coordinator is a Lead too. */
export function titleOf(
  conversation: Pick<StoredConversation, "title" | "coordinatorOf">,
): string {
  return conversation.coordinatorOf !== undefined &&
    conversation.title === "Coordinator"
    ? "Lead"
    : conversation.title;
}

/** The folder a conversation starts in: its project's first. */
export function folderFor(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
): string | undefined {
  // A worker given the dev worktree works there, not in the project's folder.
  if (conversation?.checkout !== undefined) return conversation.checkout.path;
  const project = projectOf(state, conversation).project;
  if (project !== undefined) return project.folders[0];
  // A conversation outside every project works in its own folder under the Workstation folder.
  if (conversation?.folder !== undefined) return conversation.folder;
  // The global coordinator has no project: it works in the folders the owner gave it.
  return conversation !== undefined && conversation.id === state.coordinator
    ? state.workspaceFolders?.[0]
    : undefined;
}
