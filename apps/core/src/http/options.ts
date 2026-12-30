// What the web address answers with: every part of the running Core that a route reaches.
import type { Scheduler } from "../agent/builtins/kernel.ts";
import type { Rtk } from "../agent/tools/rtk.ts";
import type { Artifacts } from "../apps/artifacts/artifacts.ts";
import type { StudioHost } from "../apps/studios/host.ts";
import type { WidgetHost } from "../apps/widgets/host.ts";
import type { Logger } from "../base/logging/logger.ts";
import type { PreferencesStore } from "../base/preferences/store.ts";
import type { PromptShelf } from "../base/prompts/saved.ts";
import type { SecretStore } from "../base/secrets/store.ts";
import type { NativePicker } from "../computer/files/native-picker.ts";
import type { PathOpener } from "../computer/files/open-path.ts";
import type { Terminals } from "../computer/files/terminals.ts";
import type { LoadHistory } from "../computer/machine/load.ts";
import type { ConversationHost } from "../conversation/host.ts";
import type { Backups } from "../install/running/backups.ts";
import type { LoginStart } from "../install/running/login-start.ts";
import type { Updates } from "../install/running/updates.ts";
import type { ClaudeConnections } from "../models/claude-code/connections/connections.ts";
import type { ClaudeProgram } from "../models/claude-code/program.ts";
import type { Media } from "../models/media/media.ts";
import type { BackgroundChoice } from "../models/providers/background.ts";
import type { ExtraModelChoice } from "../models/providers/extra-models.ts";
import type { ProviderHost } from "../models/providers/host.ts";
import type { UsageDays } from "../models/usage/days.ts";
import type { Spending } from "../models/usage/spending.ts";
import type { Subscriptions } from "../models/usage/subscriptions.ts";
import type { Auth } from "../safety/auth/auth.ts";
import type { Connect } from "./connect.ts";
import type { HomeNetwork } from "./home-network.ts";
import type { Address } from "./listen.ts";

export type HttpOptions = {
  auth: Auth;
  conversation: ConversationHost;
  providers: ProviderHost;
  preferences: PreferencesStore;
  scheduler: Scheduler;
  /** The machine's CPU and memory, now and over the last minutes. */
  load: LoadHistory;
  /** Update checks and Update now. */
  updates: Updates;
  backups: Backups;
  loginStart: LoginStart;
  /** The machine folder, and its logs, for the update script. */
  machineHome: string;
  /** The owner's folder Core uses now, and the one its next start will use (they differ after a move, until a restart). */
  folders?: () => Promise<{ folder: string; nextFolder: string }>;
  logs: string;
  /** The folder of the built web app, or undefined when another server (Vite) serves it. */
  webDist: string | undefined;
  /** The session cookie's name at the page's address: its own per machine folder (safety/auth/auth.ts). */
  sessionCookie?: () => string;
  /** Which origins may call Core, and where login links lead. */
  address: Pick<
    Address,
    "origins" | "url" | "page" | "lasting" | "showPage" | "endLines"
  >;
  /** Core on the owner's home network, while they have it on. */
  home: HomeNetwork;
  /** What connecting a device takes. */
  connect: Connect;
  log: Logger;
  /** This computer's own file picker, when Core runs on a desktop. */
  picker: NativePicker | undefined;
  /** Opens checked paths in this computer's file manager, when Core runs on a desktop. */
  opener?: PathOpener | undefined;
  /** The owner's shells for the terminal panel. */
  terminals?: Terminals | undefined;
  /** The studios Core found, their routes, screens and streams. */
  studios?: StudioHost | undefined;
  /** The prompts the owner saved. */
  prompts: PromptShelf;
  /** Where the widgets sit. */
  widgets: WidgetHost;
  /** The pages agents made to look at. */
  artifacts: Artifacts;
  /** Tokens and cost per day (models/usage/days.ts). */
  usageDays?: UsageDays | undefined;
  /** What each subscription has used (models/usage/subscriptions.ts). */
  subscriptions: Subscriptions;
  /** What paid keys cost and the limits on it (models/usage/spending.ts). */
  spending: Spending;
  /** The image and decision models (models/providers/extra-models.ts). */
  extras: ExtraModelChoice;
  /** The engines for sound (models/media/media.ts). */
  media: Media;
  /** The Claude Code installed here, for Preferences. */
  claudeCode: Pick<
    ClaudeProgram,
    | "status"
    | "used"
    | "addAccount"
    | "nameAccount"
    | "removeAccount"
    | "planUse"
  >;
  /** What it brings to conversations: its MCP servers and plugins. */
  connections: ClaudeConnections;
  /** The model for Core's own small jobs (models/providers/background.ts). */
  background: BackgroundChoice;
  /** rtk, for Tools › Shorter command output. */
  rtk?: Rtk;
  /** The owner's secrets: names and dates out, values in only. */
  secrets?: SecretStore | undefined;
};
