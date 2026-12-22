// This machine: about, updates, load, and opening a folder elsewhere.

import { statfs } from "node:fs/promises";
import { cpus, freemem, homedir, hostname, loadavg, totalmem } from "node:os";
import { OpenIn } from "@workstation/protocol";
import { aboutInfo, listLicences } from "../../machine/about.ts";
import { findCommands } from "../../machine/commands.ts";
import { findOpenInApps, openIn } from "../../machine/open-in.ts";
import { RequestError } from "../../shared/errors.ts";
import type { Api } from "../router.ts";

export function machineRoutes({ on, options }: Api): void {
  const { conversation, preferences, updates } = options;
  on("GET", "/api/about", async () => ({
    ...(await aboutInfo()),
    ...(await options.folders?.()),
  }));
  on("GET", "/api/licences", async () => ({ licences: await listLicences() }));
  // Updates: the last check (the status bar's), a check now, and Update now, which runs apart from Core.
  on("GET", "/api/about/updates", () => updates.state());
  on("POST", "/api/about/updates", () => updates.check());
  on(
    "POST",
    "/api/about/update",
    () => updates.run(options.machineHome, options.logs),
    202,
  );
  on("GET", "/api/open-in", () => findOpenInApps());
  on("POST", "/api/open-in", async (c) => {
    const { kind, folder } = await c.body(OpenIn);
    // Only a folder the workspace knows: a project's, the coordinator's, or a conversation's own or checkout.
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
    ];
    if (!known.includes(folder))
      throw new RequestError(
        400,
        "Open a project's or a conversation's folder.",
      );
    return openIn(
      kind,
      folder,
      String(preferences.value("openIn.editor") ?? ""),
      String(preferences.value("openIn.terminal") ?? ""),
    );
  });
  on("GET", "/api/machine/commands", async () => ({
    commands: await findCommands(),
  }));
  // The machine's load for the status bar: CPU from the one-minute load average, memory in use.
  on("GET", "/api/machine", async () => {
    // The disk that holds the home folder, where projects and Workstation's own data usually live.
    const disk = await statfs(homedir()).catch(() => undefined);
    const cores = cpus().length;
    return {
      hostname: hostname(),
      cores,
      ...(disk === undefined
        ? {}
        : {
            diskUsed: (disk.blocks - disk.bfree) * disk.bsize,
            diskTotal: disk.blocks * disk.bsize,
          }),
      cpu: Math.min(
        100,
        Math.round(((loadavg()[0] ?? 0) / Math.max(1, cores)) * 100),
      ),
      memoryUsed: totalmem() - freemem(),
      memoryTotal: totalmem(),
    };
  });
}
