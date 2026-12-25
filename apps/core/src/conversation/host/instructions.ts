// What a conversation is told: its instruction layers with the briefing and the names of the owner's secrets, and the
// owner's own words for every conversation.
import type {
  Personalization,
  PromptList,
  UpdatePersonalization,
} from "@workstation/protocol";
import { PROFILES } from "../../profiles/profiles.ts";
import { type BriefingWork, briefing } from "../briefing.ts";
import { clashNote } from "../coordinator-files.ts";
import { instructionLayers, instructionsFor } from "../instruction-layers.ts";
import { BASE } from "../instruction-text.ts";
import { outcomeRollup, rollupLine } from "../work.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace.ts";
import { HostPart } from "./part.ts";

export class Instructions extends HostPart {
  /** Claude Code's helpers work in the project's own folder, so its Lead hears nothing there of dev worktrees. */
  #inMode(state: WorkspaceState): WorkspaceState {
    if (this.env.claude?.mode.claude !== true) return state;
    return {
      ...state,
      projects: state.projects.map(
        ({ isolation: _isolation, parallel: _parallel, ...project }) => project,
      ),
    };
  }

  /** A conversation's instructions, level by level. */
  layersOf(state: WorkspaceState, conversation: StoredConversation) {
    return instructionLayers(
      this.#inMode(state),
      conversation,
      this.host.folders.folderNote(state, conversation),
      undefined,
      this.briefing(state, conversation),
    );
  }

  /** A conversation's instructions, with the names of the owner's secrets. */
  instructionsOf(
    state: WorkspaceState,
    conversation: StoredConversation,
    role?: string,
  ) {
    const text = instructionsFor(
      this.#inMode(state),
      conversation,
      this.host.folders.folderNote(state, conversation),
      role,
      role === undefined ? this.briefing(state, conversation) : undefined,
    );
    const secrets = this.secretsNote(
      projectOf(state, conversation).project?.id,
    );
    return secrets === undefined ? text : `${text}\n\n${secrets}`;
  }

  /** The line on the secrets a conversation's bash has, last in its instructions; undefined when there are none. */
  secretsNote(projectId: string | undefined): string | undefined {
    const names = this.env.secrets?.names(projectId) ?? [];
    if (names.length === 0) return undefined;
    return `Secrets the owner saved, set in bash's environment by name: ${names.map((name) => `$${name}`).join(", ")}. Use them by name in commands (such as \`curl -H "Authorization: Bearer $${names[0]}"\`); never print, echo or write their values. Tool results show any value that slips out as [secret NAME].`;
  }

  /** The work ledger's rows, for the briefing. */
  #workItems(): BriefingWork[] {
    return this.host.work.workShown(this.store.state).work ?? [];
  }

  /** Core's briefing for Athena and a project's coordinator; undefined for any other conversation. */
  briefing(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    const profile = profileOf(state, conversation);
    if (profile !== PROFILES.athena && profile !== PROFILES.coordinator)
      return undefined;
    const workspace = { ...this.host.workspace(), projects: state.projects };
    const setup =
      this.env.newComputer &&
      profile === PROFILES.athena &&
      this.env.workstationFolder !== undefined
        ? `This computer is new to the owner's folder (${this.store.root()}): it was used on another one before. Read setup/README.md there, check each item on this computer, do what you can, and ask the owner for the rest, sign-ins always.`
        : undefined;
    const text =
      briefing(workspace, {
        caller: conversation.id,
        projectId: conversation.coordinatorOf,
        work: this.#workItems(),
        outcomes: rollupLine(
          outcomeRollup(
            (state.work ?? []).filter(
              (row) =>
                conversation.coordinatorOf === undefined ||
                row.projectId === conversation.coordinatorOf,
            ),
            Date.now(),
          ),
        ),
      }) || undefined;
    const clash =
      profile === PROFILES.athena && state.profile.operatingClashed === true
        ? clashNote(this.store.root())
        : undefined;
    return (
      [setup, clash, text, this.env.subscriptions()]
        .filter(Boolean)
        .join("\n\n") || undefined
    );
  }

  promptList(): PromptList {
    return {
      workstation: BASE,
      everyone: this.store.state.instructions ?? "",
    };
  }

  /** Sets the owner's instructions for every conversation; empty removes them. */
  setInstructions(text: string): Promise<void> {
    return this.store.update(async (state) => ({
      ...state,
      instructions: text.trim() === "" ? undefined : text,
    }));
  }

  /** Changes the owner's personalization, every conversation's base: a field given replaces it, empty text removes it. */
  updatePersonalization(
    patch: UpdatePersonalization,
  ): Promise<Personalization> {
    return this.store.change(async (state) => {
      const next: Personalization = { ...state.personalization };
      if (patch.style !== undefined) {
        if (patch.style === "default") delete next.style;
        else next.style = patch.style;
      }
      if (patch.traits !== undefined) {
        const traits = { ...next.traits, ...patch.traits };
        for (const key of Object.keys(traits) as (keyof typeof traits)[])
          if (traits[key] === "default") delete traits[key];
        if (Object.keys(traits).length === 0) delete next.traits;
        else next.traits = traits;
      }
      for (const key of ["nickname", "occupation", "about"] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        if (value.trim() === "") delete next[key];
        else next[key] = value;
      }
      return {
        state: {
          ...state,
          personalization: Object.keys(next).length === 0 ? undefined : next,
        },
        result: next,
      };
    });
  }
}
