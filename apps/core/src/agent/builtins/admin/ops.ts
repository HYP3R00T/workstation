// What the admin tools reach in the running Workstation. The conversation host fills `admin.ops` when it opens
// (conversation/host/tool-slots.ts).

import type { MessageSource, Proposal, UsageDay } from "@workstation/protocol";
import type { AdminMode } from "@workstation/protocol/settings";
import type { Level } from "../../../base/shared/version.ts";
import type { Finished } from "../../../computer/worktrees/finished.ts";
import type { HostParts } from "../../../conversation/host/parts.ts";
import type { Candidate } from "../../../install/lifecycle/stable.ts";

/** Who is calling: the global coordinator, a project's coordinator, or something that may not use admin tools. */
export type AdminScope =
  | { kind: "global" }
  | { kind: "project"; projectId: string }
  | undefined;

/** What the tools reach: the conversation host, topic by topic, and what only it can set up for them. */
export type AdminOps = {
  host: HostParts;
  scopeOf(conversationId: number): AdminScope;
  /** Missing in a Core without preferences, as in tests. */
  adminMode?: () => AdminMode;
  getSettings?: () => Record<string, unknown>;
  setSetting?: (key: string, value: unknown) => Promise<void>;
  /** Tells Athena a project's work is done or blocked. */
  reportProject(conversationId: number, report: ProjectReport): Promise<void>;
  /** Whether `handoff` is a delegation Athena sent to conversation `conversationId`. */
  isHandoff(conversationId: number, handoff: string): Promise<boolean>;
  /** The agent speaking from a conversation, as the messages it sends name it. */
  senderOf(conversationId: number): MessageSource;
  /** Changes proposed for the owner, pending first. */
  proposals(): readonly Proposal[];
  /** Set once Core counts days. */
  usageDays?: (count: number) => Promise<UsageDay[]>;
  /** One action on Workstation's own development (computer/worktrees/dev.ts). */
  dev(action: "status" | "sync" | "start" | "stop"): Promise<string>;
  /** What the app could move to, and moving it there, which only the owner's yes may start. */
  next(want?: string): Promise<Finished>;
  update(commit: string, work?: string): Promise<void>;
  /** Merges Workstation's dev branch into the main one, now or later, or lists and cancels scheduled merges (computer/worktrees/dev.ts). */
  merge(request: {
    action: "now" | "schedule" | "list" | "cancel";
    at?: string | undefined;
    unit?: string | undefined;
    work?: string | undefined;
    /** Only this commit of dev, which the owner said yes to, and then the app moves to the merge. */
    update?: string | undefined;
  }): Promise<string>;
  /** The dev version that could become the stable one, and releasing it, which only the owner's yes may start (install/lifecycle/stable.ts). */
  stable(): Promise<Candidate>;
  releaseStable(dev: string, level: Level): Promise<string>;
  /** Opens a file in the owner's editor; returns the editor's name. */
  openFile(path: string): Promise<string>;
  /** Makes a folder, only inside a folder the owner gave the global coordinator; returns its full path. */
  makeFolder(path: string): Promise<string>;
  /** Throws where it may not make one. */
  checkNewFolder(path: string): void;
};

export type ProjectReport = {
  outcome: "done" | "blocked";
  task: string;
  summary: string;
  handoff?: string | undefined;
};

/** Core sets this when it starts. */
export const admin: { ops: AdminOps | undefined } = { ops: undefined };
