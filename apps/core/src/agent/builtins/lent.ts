// What Core lends the built-in tools. The tools are made first, and the conversations, studios and widgets open with them:
// so each of these is empty until the start (start/) fills it, and a tool that is used before says that it is not there yet.
//
//   admin          the conversations, for Athena's tools     conversation/host/admin-ops.ts
//   extraModels    which models there are                     start/models.ts, start/agents.ts
//   mediaTools     the engines for sound and video            start/agents.ts
//   scheduling     the schedules                              start/agents.ts
//   studioTools    the studios, and a look at their screens   start/apps.ts
//   widgetTools    the widgets                                start/shown.ts
//   otherPrograms  conversations in other programs            start/agents.ts
//   artifactTools  the pages agents made to look at           start/shown.ts
//
// What the `agent` tool gets from the conversations is in agent/agents/use.ts.
import type { Workspace } from "@workstation/protocol";
import type { Artifacts } from "../../apps/artifacts/artifacts.ts";
import type { StudioHost } from "../../apps/studios/host.ts";
import type { WidgetHost } from "../../apps/widgets/host.ts";
import type { OtherPrograms } from "../../computer/other-programs/library.ts";
import type { Marks } from "../../computer/other-programs/marks.ts";
import type { Media } from "../../models/media/media.ts";
import type { BackgroundChoice } from "../../models/providers/background.ts";
import type { ExtraModelChoice } from "../../models/providers/extra-models.ts";
import type { AdminOps } from "./admin/ops.ts";
import type { Scheduler } from "./schedule/scheduler.ts";
import type { Visit } from "./studios/look.ts";

export const NOT_READY = "Core is still starting: try again in a moment";

export const admin: { ops: AdminOps | undefined } = { ops: undefined };

/** Which models there are, and the owner's model picker. */
export const extraModels: {
  choice: ExtraModelChoice | undefined;
  picker: () => readonly string[];
  /** Why a conversation may not use a model now: a spending limit was reached. */
  refusal: (
    conversation: number,
    model: { provider: string; id: string },
  ) => Promise<string | undefined>;
  /** The model for Core's own small jobs, which decides when no account has a decision model. */
  background: BackgroundChoice["chosen"];
} = {
  choice: undefined,
  background: () => ({ missing: NOT_READY }),
  picker: () => [],
  // Nobody knows the limits yet.
  refusal: async () => `${NOT_READY}.`,
};

export const mediaTools: { media: Media | undefined } = { media: undefined };

/** The store, and the workspace to find sections and the caller's place. */
export const scheduling: {
  scheduler: Scheduler | undefined;
  workspace: (() => Workspace) | undefined;
} = { scheduler: undefined, workspace: undefined };

export const studioTools: {
  host: StudioHost | undefined;
  /** Signs in to the web app for a look at a screen; undefined where Core has no web app to show. */
  visit: (() => Promise<Visit>) | undefined;
} = { host: undefined, visit: undefined };

export const widgetTools: { host: WidgetHost | undefined } = {
  host: undefined,
};

/** The conversations in other programs, how far each reader got, and where the owner puts copies of their chats. */
export const otherPrograms: {
  library: OtherPrograms | undefined;
  marks: Marks | undefined;
  imports: string;
} = { library: undefined, marks: undefined, imports: "" };

export const artifactTools: { artifacts: Artifacts | undefined } = {
  artifacts: undefined,
};
