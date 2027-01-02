// This machine: about, updates, load, and opening a folder elsewhere.

import { statfs } from "node:fs/promises";
import { cpus, freemem, homedir, hostname, totalmem } from "node:os";
import { resolve } from "node:path";
import {
  BackupName,
  type MachineDetail,
  type MachineLoad,
  OpenIn,
  SetLoginStart,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import { findCommands } from "../../computer/machine/commands.ts";
import { machineFacts } from "../../computer/machine/facts.ts";
import { licences } from "../../computer/machine/licences.ts";
import { findOpenInApps, openIn } from "../../computer/machine/open-in.ts";
import { Programs } from "../../computer/machine/programs.ts";
import { givenIn } from "../../conversation/runs/recording.ts";
import type { Channel } from "../../install/lifecycle/releases.ts";
import { aboutInfo } from "../../install/running/about.ts";
import { problemReport } from "../../install/running/report.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { room } from "../../safety/fence/room.ts";
import { type Api, ownersYes } from "../router.ts";

export function machineRoutes({ on, options }: Api): void {
  const { conversation, preferences, updates } = options;
  on("GET", "/api/about", async () => ({
    ...(await aboutInfo()),
    ...(await options.folders?.()),
  }));
  on("GET", "/api/report", async () => {
    return problemReport({
      logs: options.logs,
      about: await aboutInfo(),
      channel: preferences.value("updates.channel") as Channel,
      claude: (await options.claudeCode.status()).version,
    });
  });
  on("GET", "/api/licences", async () => ({ licences: await licences() }));
  // Updates: the last check (the status bar's), a check now, and Update now, which runs apart from Core.
  on("GET", "/api/about/updates", () => updates.state());
  on("POST", "/api/about/updates", () => updates.check());
  on(
    "POST",
    "/api/about/update",
    async (c) => {
      const by = signedInAs(ownersYes(c));
      const { latest } = await updates.state();
      const started = await updates.run();
      conversation.env.record.add({
        kind: "yes",
        who: "You",
        text: `Update Workstation${latest === undefined ? "" : ` to ${latest}`}\n${givenIn(by)}`,
      });
      return started;
    },
    202,
  );
  // Backups: made and restored apart from Core. A restore restarts it.
  on("GET", "/api/backups", () => options.backups.state());
  on("POST", "/api/backups", () => options.backups.make(), 202);
  on("POST", "/api/backups/check", async (c) =>
    options.backups.check((await c.body(BackupName)).name),
  );
  on(
    "POST",
    "/api/backups/restore",
    async (c) => options.backups.restore((await c.body(BackupName)).name),
    202,
  );
  on("GET", "/api/login-start", () => options.loginStart.state());
  on("PUT", "/api/login-start", async (c) =>
    options.loginStart.set((await c.body(SetLoginStart)).on),
  );
  on("GET", "/api/open-in", () => findOpenInApps());
  on("POST", "/api/open-in", async (c) => {
    const { kind, folder, file } = await c.body(OpenIn);
    // Only a folder the workspace knows: a project's, the coordinator's, a conversation's own or checkout, or one that
    // skills, agents, tools, hooks, widgets and studios are in.
    const workspace = conversation.workspace();
    const known = [
      ...workspace.projects.flatMap((item) => item.folders),
      ...(await conversation.folders.workspaceFolders()).folders.map(
        (item) => item.path,
      ),
      ...workspace.conversations.flatMap((item) => [
        item.folder,
        item.checkout?.path,
      ]),
      // The coordinator's own folder and each project's in the Workstation folder (notes.md, lead.md).
      ...conversation.coordinatorFiles.ownFolders(),
      (await options.folders?.())?.folder,
      ...(await conversation.skills.skillCatalog()).roots.map(
        (root) => root.path,
      ),
      ...(await conversation.agents.agentCatalog()).roots.map(
        (root) => root.path,
      ),
      ...(options.studios?.list().studios ?? []).map((studio) => studio.folder),
    ];
    // Or, for a file an agent changed, any folder with one of those in it.
    const inside = (path: string) =>
      resolve(path) === path &&
      path.startsWith(`${folder}/`) &&
      known.some((item) => item !== undefined && path.startsWith(`${item}/`));
    if (!known.includes(folder) && (file === undefined || !inside(file)))
      throw new RequestError(
        400,
        "Open a project's or a conversation's folder.",
      );
    return openIn(
      kind,
      folder,
      String(preferences.value("openIn.editor") ?? ""),
      String(preferences.value("openIn.terminal") ?? ""),
      file,
    );
  });
  on("GET", "/api/machine/commands", async () => ({
    commands: await findCommands(),
  }));
  const programs = new Programs();
  const memoryUsed = () => totalmem() - freemem();
  on("GET", "/api/machine", async (): Promise<MachineLoad> => {
    // The disk that holds the home folder, where projects and Workstation's own data usually live.
    const disk = await statfs(homedir()).catch(() => undefined);
    return {
      hostname: hostname(),
      cores: cpus().length,
      ...(disk === undefined
        ? {}
        : {
            // What the system keeps back for itself is nobody's to use, so it is not free.
            diskUsed: (disk.blocks - disk.bavail) * disk.bsize,
            diskTotal: disk.blocks * disk.bsize,
          }),
      cpu: options.load.cpu(),
      memoryUsed: memoryUsed(),
      memoryTotal: totalmem(),
      recent: options.load.recent(),
    };
  });
  on("GET", "/api/machine/facts", () => machineFacts());
  // For the pop-up over the status bar's load, only while it is open.
  on("GET", "/api/machine/detail", async (): Promise<MachineDetail> => {
    const found = await programs.read(
      memoryUsed(),
      options.studios?.processes(),
    );
    return {
      history: options.load.history(),
      ...given({ work: room.state() }),
      ...(found === undefined ? {} : { programs: found }),
    };
  });
}
