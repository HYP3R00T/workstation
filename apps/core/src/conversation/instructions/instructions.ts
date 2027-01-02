// What a conversation is told: its instruction layers with the briefing and the names of the owner's secrets.
import type {
  Personalization,
  UpdatePersonalization,
} from "@workstation/protocol";
import { PROFILES } from "../../agent/profiles/profiles.ts";
import { given } from "../../base/shared/given.ts";
import { type BriefingWork, briefing } from "../coordinators/briefing.ts";
import { clashNote } from "../coordinators/coordinator-files.ts";
import { HostPart } from "../host/part.ts";
import { outcomeRollup, rollupLine } from "../workers/work.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import {
  instructionLayers,
  joinLayers,
  type LiveParts,
  stateParts,
} from "./instruction-layers.ts";
import type { StateParts } from "./state-parts.ts";

export class Instructions extends HostPart {
  /** What each conversation is told of what changes, as of its last message. */
  readonly states = new Map<number, StateParts>();

  /** Reads what changes anew for a conversation, for the answer about to begin. */
  readState(state: WorkspaceState, conversation: StoredConversation): void {
    this.states.set(
      conversation.id,
      stateParts(state, conversation, this.live(state, conversation)),
    );
  }

  /** A conversation's instructions, level by level. */
  layersOf(state: WorkspaceState, conversation: StoredConversation) {
    return instructionLayers(
      state,
      conversation,
      this.host.models.program(state, conversation),
      this.host.folders.folderNote(state, conversation),
      undefined,
      this.live(state, conversation),
    );
  }

  /** All a conversation is told: what is fixed, then how things are now. */
  instructionsOf(
    state: WorkspaceState,
    conversation: StoredConversation,
    role?: string,
  ): string {
    const { fixed, now } = this.#parts(state, conversation, role);
    return [fixed, now].filter((text) => text !== "").join("\n\n");
  }

  /** What stays the same from message to message, with what there is to know of its bash. The rest goes beside it. */
  fixedOf(state: WorkspaceState, conversation: StoredConversation): string {
    return this.#parts(state, conversation).fixed;
  }

  #parts(
    state: WorkspaceState,
    conversation: StoredConversation,
    role?: string,
  ): { fixed: string; now: string } {
    const layers = instructionLayers(
      state,
      conversation,
      this.host.models.program(state, conversation),
      this.host.folders.folderNote(state, conversation),
      role,
      role === undefined ? this.live(state, conversation) : undefined,
    );
    const isNow = ({ level }: { level: string }) => level === "state";
    return {
      fixed: [
        joinLayers(layers.filter((layer) => !isNow(layer))),
        ...this.bashNotes(projectOf(state, conversation).project?.id),
      ].join("\n\n"),
      now: joinLayers(layers.filter(isNow)),
    };
  }

  /** Last in what is fixed: that rtk shortens what commands print, and the secrets bash has. */
  bashNotes(projectId: string | undefined): string[] {
    return [this.env.shortenNote(), this.secretsNote(projectId)].filter(
      (note) => note !== undefined,
    );
  }

  /** The line on the secrets a conversation's bash has; undefined when there are none. */
  secretsNote(projectId: string | undefined): string | undefined {
    const names = this.env.secrets?.names(projectId) ?? [];
    if (names.length === 0) return undefined;
    return `Secrets the owner saved, set in bash's environment by name: ${names.map((name) => `$${name}`).join(", ")}. Use them by name in commands (such as \`curl -H "Authorization: Bearer $${names[0]}"\`); never print, echo or write their values. Tool results show any value that slips out as [secret NAME].`;
  }

  /** The work ledger's rows, for the briefing. */
  #workItems(): BriefingWork[] {
    return this.host.work.workShown(this.store.state).work ?? [];
  }

  /** Core's briefing for Athena and a project's coordinator, and the plans near their limit; nothing for any other conversation. */
  live(state: WorkspaceState, conversation: StoredConversation): LiveParts {
    const profile = profileOf(state, conversation);
    if (profile !== PROFILES.athena && profile !== PROFILES.coordinator)
      return {};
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
        ...(conversation.coordinatorOf === undefined
          ? {
              tasks: this.env.tasks.state().items,
              team: this.host.team.shown(),
            }
          : {
              studioWork: this.host.studioWork.endedIn(
                conversation.coordinatorOf,
              ),
            }),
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
    return given({
      state: [setup, clash, text].filter(Boolean).join("\n") || undefined,
      plans: this.env.subscriptions(),
    });
  }

  /** Changes what agents call the owner; empty removes it. */
  updatePersonalization(
    patch: UpdatePersonalization,
  ): Promise<Personalization> {
    return this.store.change(async (state) => {
      const nickname = patch.nickname ?? state.personalization?.nickname ?? "";
      const next: Personalization = nickname.trim() === "" ? {} : { nickname };
      return {
        state: {
          ...state,
          personalization: next.nickname === undefined ? undefined : next,
        },
        result: next,
      };
    });
  }
}
