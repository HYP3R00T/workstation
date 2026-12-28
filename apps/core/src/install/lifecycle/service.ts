// Core as the systemd user service that Start at login writes (computer/machine/login-start.ts): what restarts it has to ask
// systemd, so that it stays the service.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { needSystemProgram } from "../../base/shared/system-programs.ts";

export const SERVICE = "workstation.service";

/** Where the owner's own services are. */
export const units = (): string =>
  join(
    process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
    "systemd",
    "user",
  );

export const hasService = (): boolean => existsSync(join(units(), SERVICE));

const systemctl = (args: string[]) =>
  execFileSync(needSystemProgram("systemctl"), ["--user", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 10_000,
  });

/** Whether process `pid` is the service. What it started has the same environment, so systemd has the last word. */
export function isService(pid: number, env: Record<string, string>): boolean {
  if (env.WORKSTATION_SERVICE === undefined) return false;
  try {
    return (
      Number(systemctl(["show", SERVICE, "-p", "MainPID", "--value"])) === pid
    );
  } catch {
    return false;
  }
}

/** Takes Start at login away; what runs is not stopped. */
export const removeService = (): void => {
  if (!hasService()) return;
  systemctl(["disable", SERVICE]);
  rmSync(join(units(), SERVICE), { force: true });
  systemctl(["daemon-reload"]);
};

export const stopService = (): void => {
  systemctl(["stop", SERVICE]);
};

export const startService = (): void => {
  // After a few crashes systemd refuses it, also in a version that is sound.
  systemctl(["reset-failed", SERVICE]);
  systemctl(["start", "--no-block", SERVICE]);
};
