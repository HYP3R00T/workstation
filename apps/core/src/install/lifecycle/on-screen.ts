// Says something on the screen without the desktop app, where that is what does not open: with the plain dialog of the
// owner's desktop, or else a notification.
import { spawn } from "node:child_process";
import type { FenceHelp } from "@workstation/protocol/fence-help";
import { systemProgram } from "../../base/shared/system-programs.ts";

/** Stays until the owner closes it. False without a program that can show it. */
export async function showOnScreen(help: FenceHelp): Promise<boolean> {
  const { title, text, commands = [] } = help;
  const whole = [text, ...commands].join("\n\n");
  for (const [name, args] of [
    [
      "zenity",
      [
        "--error",
        "--no-markup",
        "--width=560",
        `--title=${title}`,
        `--text=${whole}`,
      ],
    ],
    ["kdialog", ["--title", title, "--error", whole]],
    [
      "notify-send",
      [
        "--app-name=Workstation",
        "--urgency=critical",
        title,
        `${text}\n${commands.join("\n")}`,
      ],
    ],
  ] as const) {
    const program = systemProgram(name);
    if (program === undefined) continue;
    const shown = await new Promise<boolean>((done) => {
      const child = spawn(program, args, { stdio: "ignore" });
      child.once("error", () => done(false));
      // Zenity and KDialog end with 0 or 1 when they are closed; anything else is that they could not open.
      child.once("exit", (code) => done(code === 0 || code === 1));
    });
    if (shown) return true;
  }
  return false;
}
