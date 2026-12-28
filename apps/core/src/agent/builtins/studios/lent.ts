// What Core lends the studios' tools, set while Core runs.
import type { StudioHost } from "../../../apps/studios/host.ts";
import type { Visit } from "./look.ts";

export const studioTools: {
  host: StudioHost | undefined;
  /** Signs in to the web app for a look at a screen; undefined where Core has no web app to show. */
  visit: (() => Promise<Visit>) | undefined;
} = { host: undefined, visit: undefined };
