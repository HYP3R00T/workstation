// The whole workspace, and the stream of events that keeps a client up to date.

import { z } from "zod";
import { Session, SignInAsk } from "./access/sign-in.ts";
import { MemoryNote, Proposal } from "./agents/memory.ts";
import { Personalization } from "./agents/personalization.ts";
import { WorkItem } from "./agents/work.ts";
import { Artifact } from "./apps/artifacts.ts";
import { StudioList, StudioStreamEvent } from "./apps/studios.ts";
import { WidgetState } from "./apps/widgets.ts";
import { ConversationId } from "./base.ts";
import { ConversationInfo, StartsWith } from "./conversation/conversations.ts";
import { QuestionInfo } from "./conversation/questions.ts";
import { Item, Live, LiveText, Page } from "./conversation/transcript.ts";
import { ProviderState } from "./models/models.ts";
import { PlanNews, SpendingWait } from "./models/usage.ts";
import { CoreReport, InboxItem, TaskInfo } from "./projects/activity.ts";
import { CoordinatorProfile } from "./projects/coordinator.ts";
import { Project, Section } from "./projects/projects.ts";
import { TaskState } from "./projects/tasks.ts";
import { Preferences } from "./settings/preferences.ts";

export const Workspace = z.object({
  /** The coordinator: one conversation above every project, shown in its own window rather than in the lists. */
  coordinator: ConversationId,
  profile: CoordinatorProfile,
  projects: z.array(Project),
  /** What a new conversation starts with in each project that sets its own, by the project's id. */
  starts: z.record(z.string(), StartsWith).optional(),
  sections: z.array(Section),
  conversations: z.array(ConversationInfo),
  /** Every live task, for the task panel. `POST /api/tasks/:id/stop` stops one and the work it owns. */
  tasks: z.array(TaskInfo).optional(),
  /** Durable's newest reports, newest first, until `DELETE /api/reports` clears them. */
  reports: z.array(CoreReport).optional(),
  /** What arrived without the owner asking, newest first; absent while there is none. */
  inbox: z.array(InboxItem).optional(),
  /** Work that waits at a spending limit; absent while there is none. */
  spending: z.array(SpendingWait).optional(),
  /** The Claude account in use is nearly full or was, since Core started. */
  planNews: PlanNews.optional(),
  /** What the coordinators remember, oldest first; absent while there is none. */
  notes: z.array(MemoryNote).optional(),
  /** What agents call the owner; absent while it is not set. */
  personalization: Personalization.optional(),
  /** Questions waiting for the owner, saved for later, or recently resolved; absent while there is none. */
  questions: z.array(QuestionInfo).optional(),
  /** The work ledger: open work first, then the newest finished; absent while there is none. */
  work: z.array(WorkItem).optional(),
  /** Changes agents proposed: pending first, then the newest decided; absent while there is none. */
  proposals: z.array(Proposal).optional(),
});

export type Workspace = z.infer<typeof Workspace>;

/**
 * Events on a page's live line, `GET /api/events?conversation=<id>`, a WebSocket (an SSE stream without `upgrade`): the conversation's snapshot and changes, and the
 * workspace, providers and preferences. Without `conversation` it streams the coordinator; with "none", or one that no
 * longer exists, no conversation. The `type` names the event.
 */
export const ServerEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    protocol: z.number().int(),
    conversationId: z.number().int(),
    page: Page,
    live: Live,
    text: LiveText.optional(),
  }),
  z.object({ type: z.literal("items"), items: z.array(Item) }),
  /** When the work of answers sent before ended: a step is sent while its work still goes on. */
  z.object({
    type: z.literal("finished"),
    items: z.array(z.object({ id: z.number().int(), at: z.number() })),
  }),
  z.object({ type: z.literal("live"), live: Live }),
  z.object({ type: z.literal("text"), text: LiveText }),
  /** Sent every 10 seconds, so a client can tell a quiet stream from a dead one. */
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("providers"), state: ProviderState }),
  z.object({ type: z.literal("preferences"), preferences: Preferences }),
  z.object({ type: z.literal("workspace"), workspace: Workspace }),
  /** What is used of a subscription changed: read it again. */
  z.object({ type: z.literal("plans") }),
  /** The studios: at first, and when one comes, goes or is switched. */
  z.object({ type: z.literal("studios"), list: StudioList }),
  /** One studio changed, or its Core part sent its screens an event. */
  z.object({
    type: z.literal("studio"),
    id: z.string(),
    event: StudioStreamEvent,
  }),
  /** The owner's widgets and where all sit: at first, and on each change. */
  z.object({ type: z.literal("widgets"), state: WidgetState }),
  /** The data of one of the owner's widgets: at first, and on each change. */
  z.object({ type: z.literal("widget"), id: z.string(), data: z.json() }),
  /** The tasks and parked ideas: at first, and on each change. */
  z.object({ type: z.literal("tasks"), state: TaskState }),
  /** The artifacts: at first, and on each change. */
  z.object({ type: z.literal("artifacts"), list: z.array(Artifact) }),
  /** An agent showed one just now. `open`: also to someone who does not look at it yet. */
  z.object({
    type: z.literal("artifact-shown"),
    id: z.string(),
    conversationId: z.number().int(),
    open: z.boolean(),
  }),
  /** New sign-ins that wait to be allowed, and browsers that ask for one, for a window that may: at first, and on each change. */
  z.object({
    type: z.literal("sign-ins"),
    waiting: z.array(Session),
    asks: z.array(SignInAsk),
  }),
]);

export type ServerEvent = z.infer<typeof ServerEvent>;
