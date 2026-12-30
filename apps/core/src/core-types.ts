// What starts Core, and what a started one offers.
import type { StudioTiming } from "./apps/studios/studio.ts";
import type { Logger } from "./base/logging/logger.ts";
import type { DataFolder, Home } from "./base/storage/home.ts";
import type { NativePicker } from "./computer/files/native-picker.ts";
import type { PathOpener } from "./computer/files/open-path.ts";
import type { RunTailscale } from "./computer/machine/tailscale.ts";
import type { Provider } from "./models/engine/ai.ts";

export type CoreOptions = {
  /** The machine folder: `~/.workstation` unless given (or `WORKSTATION_HOME`). */
  home?: string;
  /** The owner's folder, over `WORKSTATION_DATA` and the machine's setting. */
  data?: string;
  /** How studios are watched and started again: for tests. */
  studios?: StudioTiming;
  /** 0 picks a free port. */
  port?: number;
  /** A second port for the page, which login links then lead to. */
  pagePort?: number;
  /** The port on the owner's home network, while they have that on. */
  homePort?: number;
  /** This computer's addresses there; looked up unless given (tests). */
  homeAddresses?: () => string[];
  /** Runs Tailscale's program; the one installed here unless given (tests). */
  tailscale?: RunTailscale;
  /** Say on the home network that this computer is there. On unless false (tests). */
  announce?: boolean;
  /** The built web app to serve; leave out when the web dev server serves it. */
  webDist?: string;
  /** Workstation Dev's page: the web dev server's origin, which proxies to Core and signs every browser in. */
  webOrigin?: string;
  /** Start with the scripted stub model instead of the echo model: for tests and trying the interface. */
  scripted?: boolean;
  stubTokensPerSecond?: number;
  stubToolLineDelayMs?: number;
  /** More model providers, for tests. */
  extraProviders?: readonly Provider[];
  /** What Claude Code's environment has besides the owner's, for tests. */
  claudeEnv?: Readonly<Record<string, string>>;
  /** Where Core logs; by default ~/.workstation/logs/core.log and the terminal. */
  log?: Logger;
  /** With the default log, also print to the terminal. Default true. */
  logToConsole?: boolean;
  /** This computer's file picker; found on the machine unless given. `null` turns it off (tests). */
  picker?: NativePicker | null;
  /** Opens paths in the file manager; found on the machine unless given. `null` turns it off (tests). */
  opener?: PathOpener | null;
  /** The home folder skills are looked for in; the owner's own unless given (tests). */
  userHome?: string;
  /** Continue turns the last process left unfinished. On unless false (tests). */
  resume?: boolean;
};

export type RunningCore = {
  readonly url: string;
  readonly home: Home;
  readonly data: DataFolder;
  readonly log: Logger;
  /** A fresh one-time login link. */
  loginLink(): string;
  /** Stops new turns and waits for running ones to end, at most `timeoutMs`; returns those still running. */
  drain(timeoutMs: number): Promise<number[]>;
  close(): Promise<void>;
};
