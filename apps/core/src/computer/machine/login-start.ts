// Start at login: a systemd user service that Preferences writes and removes. It is only ever Workstation's own file,
// `workstation.service`, and only the owner's own Core has it: a copy with a machine folder of its own does not.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { LoginStartState } from "@workstation/protocol";
import { needSystemProgram } from "../../base/shared/system-programs.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { APP } from "../../base/storage/app.ts";
import {
  SERVICE,
  units as unitsFolder,
} from "../../install/lifecycle/service.ts";

export type LoginStartOptions = {
  /** The app's own command that runs Core, through the link to the version that runs then; undefined without the app. */
  program: string | undefined;
  /** The user's units, `~/.config/systemd/user`; absent where this Core may not have the service. */
  units: string | undefined;
  /** Runs `systemctl --user` with these arguments; rejects when it fails. */
  systemctl: (args: string[]) => Promise<unknown>;
  path: string;
};

/** A value in a unit file: `%` starts a specifier, and quotes keep spaces. */
const quoted = (value: string) =>
  `"${value.replace(/[\\"]/g, "\\$&").replaceAll("%", "%%")}"`;

export function unitText({
  program = "",
  path,
}: Pick<LoginStartOptions, "program" | "path">): string {
  return `# Written by Workstation (Preferences, System, Start at login). Switch it off there to remove it.
[Unit]
Description=Workstation
StartLimitIntervalSec=120
StartLimitBurst=3

[Service]
WorkingDirectory=%h
ExecStart=${quoted(program)} run
Environment=${quoted(`PATH=${path}`)}
Environment=WORKSTATION_SERVICE=1
Restart=on-failure
RestartSec=5
# Running turns end first, up to 90 s.
TimeoutStopSec=150
# An update or a restore runs beside Core, and must outlive it.
KillMode=process
# A command that runs out of memory does not take Core with it.
OOMPolicy=continue

[Install]
WantedBy=default.target
`;
}

export class LoginStart {
  readonly #options: LoginStartOptions;

  constructor(options: LoginStartOptions) {
    this.#options = options;
  }

  get #file(): string | undefined {
    const { units } = this.#options;
    return units === undefined ? undefined : join(units, SERVICE);
  }

  state(): LoginStartState {
    const file = this.#file;
    return {
      available: file !== undefined,
      on: file !== undefined && existsSync(file),
    };
  }

  /** At start: a service written by an older Workstation, or for one that ran from elsewhere, is brought up to date. */
  async refresh(): Promise<void> {
    const file = this.#file;
    if (file === undefined) return;
    const now = await readFile(file, "utf8").catch(() => undefined);
    // The PATH is the one it was switched on with: this Core may run with a shorter one.
    const path = /^Environment="PATH=(.*)"$/m.exec(now ?? "")?.[1];
    if (now === undefined || path === undefined) return;
    const next = unitText(this.#options).replace(
      /^Environment="PATH=.*"$/m,
      () => `Environment="PATH=${path}"`,
    );
    if (next === now) return;
    await writeFile(file, next);
    await this.#options.systemctl(["daemon-reload"]);
  }

  async set(on: boolean): Promise<LoginStartState> {
    const file = this.#file;
    if (file === undefined)
      throw new WorkspaceError(409, "Only your own Workstation has this.");
    const { program, systemctl } = this.#options;
    if (on) {
      if (program === undefined)
        throw new WorkspaceError(409, "Install Workstation first.");
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, unitText(this.#options));
      try {
        await systemctl(["daemon-reload"]);
        await systemctl(["enable", SERVICE]);
      } catch (error) {
        await rm(file, { force: true });
        throw new WorkspaceError(
          409,
          `systemd refused it: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else if (existsSync(file)) {
      // Not stopped: this may be the service itself.
      await systemctl(["disable", SERVICE]).catch(() => undefined);
      await rm(file, { force: true });
      await systemctl(["daemon-reload"]).catch(() => undefined);
    }
    return this.state();
  }
}

/** For this Core: `own` when it is the owner's own, on its usual machine folder. */
export function ownLoginStart(own: boolean): LoginStart {
  return new LoginStart({
    program: APP && join(APP.current, "bin", "workstation"),
    path: process.env.PATH ?? "",
    units: own && process.platform === "linux" ? unitsFolder() : undefined,
    systemctl: async (args) =>
      promisify(execFile)(needSystemProgram("systemctl"), ["--user", ...args], {
        timeout: 10_000,
      }),
  });
}
