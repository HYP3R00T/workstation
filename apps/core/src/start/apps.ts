// Fifth step: what the owner sees besides the chat: studios, widgets, artifacts, and the usage of each day.
import { homedir } from "node:os";
import { resolve } from "node:path";
import { admin, studioTools, visitor } from "../agent/builtins/kernel.ts";
import { clearBuilds } from "../apps/studios/build/builds.ts";
import { StudioHost } from "../apps/studios/host.ts";
import { restingAfter } from "../apps/studios/process/rest.ts";
import type { CoreOptions } from "../core-types.ts";
import type { Address } from "../http/listen.ts";
import { CLAUDE_CODE } from "../models/claude-code/models.ts";
import { UsageDays } from "../models/usage/days.ts";
import { type Auth, sessionCookieName } from "../safety/auth/auth.ts";
import type { Agents } from "./agents.ts";
import type { Closing } from "./closing.ts";
import type { Models } from "./models.ts";
import { openShown } from "./shown.ts";
import type { Stores } from "./stores.ts";

export type Apps = Awaited<ReturnType<typeof openApps>>;

export async function openApps(
  options: CoreOptions,
  stores: Stores,
  auth: Auth,
  models: Models,
  agents: Agents,
  /** Where the page is, and whether anyone serves it. */
  web: { address: Address; served: boolean },
  closing: Closing,
) {
  const { home, data, preferences, secrets, log } = stores;
  const { conversations, scheduler, media } = agents;
  const sessionCookie = () =>
    sessionCookieName(resolve(home.root), resolve(homedir(), ".workstation"));
  await clearBuilds(home.sandboxes);
  const studios = await StudioHost.open({
    roots: agents.studioRoots,
    scheduler,
    providers: models.providers,
    secrets,
    home: data.studioCode,
    older: home.studios,
    data: data.studioData,
    sandboxes: home.sandboxes,
    saves: home.studioSaves,
    yeses: conversations.env.yeses,
    config: data.studioConfig,
    conversations,
    media,
    log,
    rest: restingAfter(
      () => Number(preferences.value("studios.restMinutes")) || 0,
    ),
    ...options.studios,
  });
  closing.add("stop the studios", () => studios.close());
  studioTools.host = studios;
  // A studio's screen opens in the web app, as someone signed in for that long only.
  if (web.served)
    studioTools.visit = visitor(
      auth,
      () => web.address.lasting,
      sessionCookie,
      () => web.address.page,
    );
  closing.add("take the studios from the tools", () => {
    studioTools.host = undefined;
    studioTools.visit = undefined;
  });

  const usageDays = await openUsageDays(stores, models, agents, closing);
  const shown = await openShown({
    data,
    yeses: home.widgets,
    conversations,
    studios,
    log,
    watch: options.studios?.watch !== false,
  });
  closing.add("close the widgets and artifacts", () => shown.close());
  return { studios, usageDays, ...shown, sessionCookie };
}

async function openUsageDays(
  { home, preferences, log }: Stores,
  { subscriptions, claude }: Models,
  { conversations }: Agents,
  closing: Closing,
): Promise<UsageDays> {
  const usageDays = await UsageDays.open(home.usageDays, log, async () => {
    const { total, models } = await conversations.usage.usage();
    return { tokens: total.totalTokens, cost: total.cost, models };
  });
  closing.add("stop counting by day", () => usageDays.close());
  const { answers } = conversations.env.record;
  usageDays.helpersFrom = () => (answers.helped ? answers.since : undefined);
  conversations.answers.onHelpers = (tokens, id) =>
    subscriptions.spentBy(CLAUDE_CODE, claude.saved.of(id)?.account, tokens);
  conversations.history.settings = () => preferences.get().values;
  closing.add(
    "stop keeping old settings",
    preferences.subscribe(() => conversations.history.look()),
  );
  // Athena's trace (usage) reads the daily totals too.
  if (admin.ops !== undefined)
    admin.ops.usageDays = (count) => usageDays.list(count);
  conversations.workDone.days = (count) => usageDays.list(count);
  return usageDays;
}
