// Starts Core, step by step, and stops it the other way round. Each step is a file in start/.
import { scheduling } from "./agent/builtins/kernel.ts";
import { sweepArchives } from "./conversation/workspace/archive-sweep.ts";
import type { CoreOptions, RunningCore } from "./core-types.ts";
import { openAddress, planAddress } from "./start/address.ts";
import { openAgents } from "./start/agents.ts";
import { openApps } from "./start/apps.ts";
import { Closing } from "./start/closing.ts";
import { openMachine } from "./start/machine.ts";
import { openModels } from "./start/models.ts";
import { openSafety } from "./start/safety.ts";
import { openStores } from "./start/stores.ts";

export type { Discovery } from "./base/storage/discovery.ts";
export type { CoreOptions, RunningCore } from "./core-types.ts";

export async function startCore(
  options: CoreOptions = {},
): Promise<RunningCore> {
  const closing = new Closing();
  const closeLog = () => {
    if (options.log === undefined) closing.log.close();
  };
  try {
    const stores = await openStores(options, closing);
    const auth = await openSafety(options, stores, closing);
    const models = await openModels(options, stores, closing);
    const agents = await openAgents(options, stores, models, closing);
    const web = planAddress(options, stores.log);
    const apps = await openApps(
      options,
      stores,
      auth,
      models,
      agents,
      web,
      closing,
    );
    const { conversations, scheduler } = agents;
    const machine = openMachine(options, stores, conversations, closing);
    await openAddress(
      options,
      { stores, auth, models, agents, apps, machine },
      web,
      closing,
    );

    const { home, data, log, activity, preferences } = stores;
    activity.add({ at: Date.now(), kind: "started", title: "Workstation" });
    await scheduler.start();
    // From here on they start agents, so they stop before anything an agent may use.
    agents.schedulerEndsNow();
    closing.add(
      "stop archiving old conversations",
      sweepArchives(
        conversations,
        () => Number(preferences.value("conversations.archiveDays")) || 0,
        log,
      ),
    );
    const { address } = web;
    let closed: Promise<void> | undefined;
    return {
      url: address.url,
      home,
      data,
      log,
      loginLink: () => `${address.page}/login?code=${auth.issueCode().code}`,
      drain: async (timeoutMs) => {
        // Scheduled messages wait for the next Core: none starts while this one drains.
        await scheduler.close();
        scheduling.scheduler = undefined;
        return conversations.runs.drain(timeoutMs);
      },
      close: () => {
        closed ??= closing.end().then((failures) => {
          log.info("stopped");
          closeLog();
          if (failures.length > 0) throw failures[0];
        });
        return closed;
      },
    };
  } catch (error) {
    await closing.end();
    closing.log.error("failed to start", { error });
    closeLog();
    throw error;
  }
}
