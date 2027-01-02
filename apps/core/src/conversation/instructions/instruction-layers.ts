// A conversation's instructions, put together from its parts: Workstation's, the owner's, its profile's, its place's and
// what changes while it runs.

import { dirname } from "node:path";
import {
  type InstructionLayer,
  mergeCoordinatorSections,
  type Project,
} from "@workstation/protocol";
import {
  PROFILES,
  type Profile,
  renderProfile,
} from "../../agent/profiles/profiles.ts";
import { given } from "../../base/shared/given.ts";
import { renamedNote } from "../../base/shared/renamed-tools.ts";
import { checkoutNote } from "../../computer/worktrees/checkouts.ts";
import type { Program } from "../../models/programs/program.ts";
import { ATHENA_NOTES_LIMIT } from "../coordinators/notes-file.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import {
  baseFor,
  DELETE_RULE,
  SIDE_CHAT_RULE,
  sandboxNote,
} from "./instruction-text.ts";
import { type StateParts, statePartsIn } from "./state-parts.ts";

/** What Core works out for a coordinator: its briefing (conversation/coordinators/briefing.ts), and the plans near their limit. */
export type LiveParts = Pick<StateParts, "state" | "plans">;

/** What a profile's `{variables}` stand for in one conversation. */
function profileVariables(
  state: WorkspaceState,
  project: Project | undefined,
): Record<string, string | undefined> {
  return {
    name: state.profile.name,
    "coordinator.folder": state.profile.folder,
    // The owner's folder, which holds hers.
    "owner.folder":
      state.profile.folder === undefined
        ? undefined
        : dirname(state.profile.folder),
    "project.name": project?.name,
    "project.review": project?.review === true ? "on" : undefined,
    "project.isolation": project?.isolation === true ? "on" : undefined,
    "project.parallel":
      project?.isolation === true && project.parallel === true
        ? "on"
        : undefined,
    "rules.delete": DELETE_RULE,
  };
}

/** A project's notes, as every conversation in it reads them. */
function memoryText(state: WorkspaceState, scope: string): string {
  const notes = (state.notes ?? []).filter((note) => note.scope === scope);
  if (notes.length === 0) return "";
  const head =
    scope === "global"
      ? "Your own notes (notes.md in your folder), kept between conversations, each with its ID:"
      : "Notes this project's coordinator keeps between conversations, each with its ID:";
  const used = notes.reduce((sum, note) => sum + note.text.length + 3, 0);
  const full =
    scope === "global" && used >= ATHENA_NOTES_LIMIT * 0.8
      ? `\n\nYour notes hold ${used} of ${ATHENA_NOTES_LIMIT} characters: merge or drop some, or move details into topics/, before adding more.`
      : "";
  return `${head}\n${notes.map((note) => `- [${note.id}] ${note.text}`).join("\n")}${full}`;
}

/** Instructions someone wrote, and what the tools in them are called now. */
const withNames = (text: string): string =>
  [text, renamedNote(text)].filter(Boolean).join("\n\n");

/** A profile's own instructions for one conversation: its file, with the variables filled in. */
function profileInstructions(
  state: WorkspaceState,
  profile: Profile,
  project?: Project,
): string {
  return withNames(renderProfile(profile, profileVariables(state, project)));
}

/**
 * The parts of a conversation's instructions, in the one order every conversation gets them, general before
 * specific and fixed before changing:
 *
 * 1. Base: Workstation's own text, the same for every conversation that one program answers in.
 * 2. Owner: what to call them.
 * 3. Profile: who the agent is here (Athena, a coordinator, a worker), from its file. A plain conversation has none.
 * 4. Place: the project and section, its folders and saved commands, then the project's, section's and
 *    conversation's own instructions.
 * 5. State: what changes while the conversation runs (the project's status note and notes, or a side chat's rule),
 *    and last a coordinator's briefing. In the prompt each of these is a section of its own (state-parts.ts).
 *
 * Every level the conversation has is listed, empty or not, so each can be edited. `role` is the agent a new worker
 * plays, which goes with its profile.
 */
export function instructionLayers(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
  /** What answers in it, which may know already how to work. */
  program: Program,
  /** Where it keeps what it makes (the Workstation folder), after its folders. */
  folderNote?: string,
  role?: string,
  /** What Core works out for a coordinator at each message, last of all. */
  live?: LiveParts,
): InstructionLayer[] {
  const { project, section } = projectOf(state, conversation);
  const profile = profileOf(state, conversation);
  const layers: InstructionLayer[] = [
    { level: "workstation", text: baseFor(program) },
    {
      level: "personal",
      text:
        state.personalization?.nickname === undefined
          ? ""
          : `Call the owner ${state.personalization.nickname}.`,
    },
  ];
  if (profile !== undefined)
    layers.push({
      level: "profile",
      name: profile.name,
      text: profileInstructions(state, profile, project),
    });
  if (role !== undefined && role.trim() !== "")
    layers.push({ level: "profile", name: "role", text: role });
  // A project's Lead reads its own lead.md after its profile: how it runs this project.
  if (
    conversation?.coordinatorOf !== undefined &&
    profile === PROFILES.coordinator &&
    project?.lead !== undefined
  )
    layers.push({
      level: "profile",
      name: "lead",
      text: withNames(project.lead),
    });
  // The owner's own words for Athena, which they edit as her instructions.
  if (profile === PROFILES.athena)
    layers.push({
      level: "coordinator",
      text: mergeCoordinatorSections(state.profile),
    });
  const place =
    project === undefined
      ? "This conversation belongs to no project."
      : `This conversation is in the project "${project.name}"${section === undefined || conversation?.coordinatorOf !== undefined ? "" : `, section "${section.name}"`}.`;
  const folders =
    project === undefined || project.folders.length === 0
      ? undefined
      : project.folders.length === 1
        ? `You work in the project's folder: ${project.folders[0]}`
        : `This project's folders:\n${project.folders.map((folder, index) => `- ${folder}${index === 0 ? " (you start here)" : ""}`).join("\n")}`;
  layers.push({
    level: "place",
    text: [
      place,
      folders,
      folderNote,
      project?.sandbox === true ? sandboxNote(project.network) : undefined,
      project?.commands === undefined
        ? undefined
        : `Commands the owner saved for this project, run from its folder (use them to build and check your work):\n${project.commands.map((item) => `- ${item.name}: \`${item.command}\``).join("\n")}`,
      conversation?.checkout === undefined
        ? undefined
        : checkoutNote(conversation.checkout),
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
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
  if (conversation !== undefined && profile !== PROFILES.athena)
    layers.push({
      level: "conversation",
      id: String(conversation.id),
      text: conversation.instructions ?? "",
    });
  // What changes while the conversation runs comes last, so the parts before it stay as they were.
  layers.push({
    level: "state",
    text: stateText(stateParts(state, conversation, live)),
  });
  return layers;
}

/** What changes while a conversation runs, part by part (state-parts.ts). */
export function stateParts(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
  live: LiveParts = {},
): StateParts {
  const { project } = projectOf(state, conversation);
  const profile = profileOf(state, conversation);
  const status =
    project === undefined
      ? undefined
      : project.status !== undefined
        ? profile?.workers === undefined
          ? `Where the project stands, from its coordinator's status note:\n${project.status.text}`
          : `The project's status note now:\n${project.status.text}`
        : profile?.workers === undefined
          ? undefined
          : "The project's status note is empty.";
  const notes =
    project === undefined
      ? profile === PROFILES.athena
        ? memoryText(state, "global")
        : undefined
      : memoryText(state, project.id);
  return {
    ...given({ project_status: status, notes }),
    ...(conversation?.sideOf === undefined
      ? {}
      : { side_chat: SIDE_CHAT_RULE }),
    ...live,
  };
}

export const stateText = (parts: StateParts): string =>
  statePartsIn(parts)
    .map(([, text]) => text)
    .join("\n\n");

export function joinLayers(layers: readonly InstructionLayer[]): string {
  return layers
    .map((layer) => layer.text.trim())
    .filter((text) => text.length > 0)
    .join("\n\n");
}

/** The instructions a conversation runs with: its layers, joined. */
export function instructionsFor(
  state: WorkspaceState,
  conversation: StoredConversation | undefined,
  program: Program,
  folderNote?: string,
  role?: string,
  live?: LiveParts,
): string {
  return joinLayers(
    instructionLayers(state, conversation, program, folderNote, role, live),
  );
}
