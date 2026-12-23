// An invisible desktop of its own for the tests that open the packed app. It needs sway.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const RUNTIME = process.env.XDG_RUNTIME_DIR ?? "";

export const noDesk = existsSync("/usr/bin/sway")
  ? undefined
  : "it needs sway for an invisible desktop";

const displays = () =>
  readdirSync(RUNTIME).filter((name) => /^wayland-\d+$/.test(name));

/** Starts it, and gives what a program needs to open its windows there, with `home` for its home folder. */
export async function openDesk(
  home: string,
): Promise<{ desk: ChildProcess; env: NodeJS.ProcessEnv }> {
  const before = displays();
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: home,
    XDG_RUNTIME_DIR: RUNTIME,
    XDG_SESSION_TYPE: "wayland",
    // Without a bus Chromium stays in the memory limit this runs under.
    DBUS_SESSION_BUS_ADDRESS: "disabled:",
  };
  const desk = spawn("/usr/bin/sway", ["-c", "/dev/null"], {
    env: {
      ...env,
      ...{ WLR_BACKENDS: "headless", WLR_RENDERER: "pixman" },
      WLR_LIBINPUT_NO_DEVICES: "1",
    },
    stdio: "ignore",
  });
  for (;;) {
    await delay(100);
    assert.equal(desk.exitCode, null, "the desktop ended");
    const display = displays().find((name) => !before.includes(name));
    if (display !== undefined)
      return { desk, env: { ...env, WAYLAND_DISPLAY: display } };
  }
}
