// Last step: Core listens, so that the apps and the command `workstation` reach it, and says where it is.
import { existsSync } from "node:fs";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import type { Logger } from "../base/logging/logger.ts";
import { PromptShelf } from "../base/prompts/saved.ts";
import { DEFAULT_PORT, HOME_PORT, originAt } from "../base/shared/address.ts";
import { given } from "../base/shared/given.ts";
import { inBackground } from "../base/shared/in-background.ts";
import type { Discovery } from "../base/storage/discovery.ts";
import { writePrivateFile } from "../base/storage/home.ts";
import { webIsOn } from "../base/storage/web-switch.ts";
import { findNativePicker } from "../computer/files/native-picker.ts";
import { findPathOpener } from "../computer/files/open-path.ts";
import { runTailscale } from "../computer/machine/tailscale.ts";
import type { CoreOptions } from "../core-types.ts";
import { Announcement } from "../http/announce.ts";
import { Connect } from "../http/connect.ts";
import { createHandler } from "../http/handler.ts";
import { HomeNetwork } from "../http/home-network.ts";
import { Address } from "../http/listen.ts";
import type { Auth } from "../safety/auth/auth.ts";
import type { Agents } from "./agents.ts";
import type { Apps } from "./apps.ts";
import type { Closing } from "./closing.ts";
import type { Machine } from "./machine.ts";
import type { Models } from "./models.ts";
import type { Stores } from "./stores.ts";

/** Where the page will be, before anything listens there. */
export function planAddress(options: CoreOptions, log: Logger) {
  const address = new Address(
    options.webOrigin ??
      (options.pagePort === undefined ? undefined : originAt(options.pagePort)),
  );
  const webDist =
    options.webDist !== undefined && existsSync(options.webDist)
      ? options.webDist
      : undefined;
  if (options.webDist !== undefined && webDist === undefined)
    log.warn(
      `no web build at ${options.webDist}; run \`pnpm --filter @workstation/web build\` to serve the web app`,
    );
  return {
    address,
    webDist,
    served: webDist !== undefined || options.webOrigin !== undefined,
  };
}

export async function openAddress(
  options: CoreOptions,
  parts: {
    stores: Stores;
    auth: Auth;
    models: Models;
    agents: Agents;
    apps: Apps;
    machine: Machine;
  },
  { address, webDist }: ReturnType<typeof planAddress>,
  closing: Closing,
): Promise<void> {
  const { stores, auth, models, agents, apps, machine } = parts;
  const { home, data, log } = stores;
  const homeNetwork = new HomeNetwork({
    machineHome: home.root,
    port: options.homePort ?? HOME_PORT,
    log,
    ...given({ addresses: options.homeAddresses }),
  });
  const connect = new Connect({
    ...{ machineHome: home.root, auth, address, home: homeNetwork, log },
    tailscale: options.tailscale ?? runTailscale,
    // Only Workstation Dev has its page from another server.
    dev: options.webOrigin !== undefined,
  });
  const handler = createHandler({
    ...machine,
    machineHome: home.root,
    folders: async () => ({
      folder: data.root,
      nextFolder: (await stores.dataFolder()).root,
    }),
    logs: home.logs,
    studios: apps.studios,
    widgets: apps.widgets,
    artifacts: apps.artifacts,
    prompts: new PromptShelf(data.prompts),
    usageDays: apps.usageDays,
    subscriptions: models.subscriptions,
    spending: models.spending,
    extras: models.extras,
    media: agents.media,
    claudeCode: models.claude.program,
    connections: models.claude.connections,
    background: models.background,
    secrets: stores.secrets,
    rtk: models.rtk,
    auth,
    conversation: agents.conversations,
    providers: models.providers,
    preferences: stores.preferences,
    scheduler: agents.scheduler,
    webDist,
    address,
    home: homeNetwork,
    connect,
    sessionCookie: apps.sessionCookie,
    log,
    picker:
      options.picker === undefined
        ? await findNativePicker()
        : (options.picker ?? undefined),
    opener:
      options.opener === undefined
        ? findPathOpener()
        : (options.opener ?? undefined),
  });
  closing.add("stop listening", () => address.close());
  await address.listen(options.port ?? DEFAULT_PORT, handler);
  await address.showPage(webIsOn(home.root), options.pagePort);
  if (options.announce !== false) {
    const said = new Announcement(homeNetwork, connect.name);
    homeNetwork.watch(() =>
      inBackground(said.turn(), log, "tell the home network of this computer"),
    );
    closing.add("stop telling the home network", () => said.close());
  }
  closing.add("leave the home network", () => homeNetwork.close());
  await homeNetwork.start(handler);
  const discovery: Discovery = {
    pid: process.pid,
    url: address.url,
    startedAt: new Date().toISOString(),
    protocol: PROTOCOL_VERSION,
    page: address.page,
  };
  for (const path of [home.running, home.discovery])
    await writePrivateFile(path, `${JSON.stringify(discovery, null, 2)}\n`);
}
