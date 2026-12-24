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
  type UpdateCheck,
} from "@workstation/protocol";
import { signedInAs } from "../../auth/auth.ts";
import { givenIn } from "../../conversation/host/recording.ts";
import { fenceState } from "../../fence/fence.ts";
import { aboutInfo } from "../../machine/about.ts";
import { findCommands } from "../../machine/commands.ts";
import { licences } from "../../machine/licences.ts";
import { findOpenInApps, openIn } from "../../machine/open-in.ts";
import { Programs } from "../../machine/programs.ts";
import { RequestError } from "../../shared/errors.ts";
import { type Api, type Call, ownersYes } from "../router.ts";

const unfenced = () => {
  const fence = fenceState();
  return fence.on ? {} : { unfenced: fence.why };
};

export function machineRoutes({ on, options }: Api): void {
  const { conversation, preferences, updates } = options;
  on("GET", "/api/about", async () => ({
    ...(await aboutInfo()),
    ...(await options.folders?.()),
    ...unfenced(),
  }));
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
  // A trial: what going back would cost, and the owner's Keep and Go back.
  on("GET", "/api/trial/back", () => updates.wayBack());
  /** What the owner does with the version on trial, written down once it was done. */
  const endTrial = async (
    c: Call,
    what: string,
    end: () => Promise<UpdateCheck>,
  ) => {
    const by = signedInAs(ownersYes(c));
    const { trial } = await updates.state();
    const now = await end();
    conversation.env.record.add({
      kind: "yes",
      who: "You",
      text: `${what} ${trial?.commit}, the version on trial\n${givenIn(by)}`,
    });
    return now;
  };
  on("POST", "/api/trial/keep", (c) =>
    endTrial(c, "Keep", () => updates.keep()),
  );
  on(
    "POST",
    "/api/trial/back",
    (c) => endTrial(c, "Go back from", () => updates.back()),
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
            diskUsed: (disk.blocks - disk.bfree) * disk.bsize,
            diskTotal: disk.blocks * disk.bsize,
          }),
      cpu: options.load.cpu(),
      memoryUsed: memoryUsed(),
      memoryTotal: totalmem(),
    };
  });
  // For the pop-up over the status bar's load, only while it is open.
  on("GET", "/api/machine/detail", async (): Promise<MachineDetail> => {
    const found = await programs.read(
      memoryUsed(),
      options.studios?.processes(),
    );
    return {
      history: options.load.history(),
      ...(found === undefined ? {} : { programs: found }),
    };
  });
}
