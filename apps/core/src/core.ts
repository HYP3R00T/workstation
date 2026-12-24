// Starting and stopping Core: the lock, the conversation, the web address and the discovery file.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
} from "@workstation/protocol/settings";
import { Auth, sessionCookieName } from "./auth/auth.ts";
import { admin } from "./builtins/admin/ops.ts";
import {
  extraModels,
  mediaTools,
  type Scheduler,
  scheduling,
  studioTools,
  visitor,
  widgetTools,
} from "./builtins/kernel.ts";
import { ActivityLog } from "./conversation/activity-log.ts";
import { sweepArchives } from "./conversation/archive-sweep.ts";
import { harnessSettingsFrom } from "./conversation/harness-settings.ts";
import { ConversationHost } from "./conversation/host.ts";
import type { CoreOptions, Discovery, RunningCore } from "./core-types.ts";
import { openFence } from "./fence/fence.ts";
import { guard } from "./fence/guard.ts";
import { findNativePicker } from "./files/native-picker.ts";
import { findPathOpener } from "./files/open-path.ts";
import { Terminals } from "./files/terminals.ts";
import { createHandler } from "./http/handler.ts";
import { Address } from "./http/listen.ts";
import {
  createLogger,
  type Logger,
  type LogLevel,
  silentLogger,
} from "./logging/logger.ts";
import { Backups } from "./machine/backups.ts";
import { LoadHistory } from "./machine/load.ts";
import { ownLoginStart } from "./machine/login-start.ts";
import { Updates } from "./machine/updates.ts";
import { countsTo, Media } from "./media/media.ts";
import { PreferencesStore } from "./preferences/store.ts";
import { Previews } from "./previews/previews.ts";
import { PromptShelf } from "./prompts/saved.ts";
import { smallModelChoices } from "./providers/background.ts";
import { createEchoProvider } from "./providers/echo.ts";
import { ExtraModelChoice } from "./providers/extra-models.ts";
import { ProviderHost } from "./providers/host.ts";
import {
  followConnections,
  offerNewVersions,
  prunePicker,
} from "./providers/picker.ts";
import { openScheduler } from "./scheduler.ts";
import { createStubProvider } from "./scripted/provider.ts";
import { SecretStore } from "./secrets/store.ts";
import { DEFAULT_PORT, originAt } from "./shared/address.ts";
import { COPY } from "./shared/copy.ts";
import { UNUSED_MS } from "./shared/use.ts";
import {
  dataUserHome,
  emptyStaging,
  guardedOf,
  prepareHome,
  removeFile,
  resolveDataFolder,
  resolveHome,
  writePrivateFile,
} from "./storage/home.ts";
import { openDataFolder } from "./storage/layout.ts";
import { acquireLock } from "./storage/lock.ts";
import { webIsOn } from "./storage/web-switch.ts";
import { firstRoots } from "./studios/brings.ts";
import { clearBuilds } from "./studios/builds.ts";
import { StudioHost } from "./studios/host.ts";
import { Rtk } from "./tools/rtk.ts";
import { UsageDays } from "./usage/days.ts";
import { openMeters } from "./usage/open.ts";
import { WidgetHost } from "./widgets/host.ts";

export type { CoreOptions, Discovery, RunningCore } from "./core-types.ts";

export async function startCore(
  options: CoreOptions = {},
): Promise<RunningCore> {
  const home = resolveHome(options.home);
  // Everything Core creates, Durable's storage included, is owner-only.
  process.umask(0o077);
  await prepareHome(home);
  const userHome = options.userHome ?? dataUserHome(home);
  const data = await resolveDataFolder(
    home,
    userHome,
    options.data ?? process.env.WORKSTATION_DATA,
  );
  const lock = acquireLock(home.lock);
  // What a Core that was ended left there. Only one runs, and no agent does yet.
  await emptyStaging(home);
  // One Core per owner's folder too: two machine folders may name the same one.
  let dataLock: ReturnType<typeof acquireLock> | undefined;
  let conversation: ConversationHost | undefined;
  let scheduler: Scheduler | undefined;
  let studioHost: StudioHost | undefined;
  let providers: ProviderHost | undefined;
  const address = new Address(
    options.webOrigin ??
      (options.pagePort === undefined ? undefined : originAt(options.pagePort)),
  );
  let log: Logger = silentLogger;
  let unsubscribeLevel = () => {};
  let unguard = () => {};
  let unlimit = () => {};
  /** What ends what was begun when Core fails to start: a watcher or a timer left keeps its process alive. */
  const begun: (() => unknown)[] = [];
  try {
    const auth = await Auth.open({
      tokenPath: home.token,
      sessionsPath: home.sessions,
    });
    // Workstation Dev signs every browser in by itself, so there is nothing to ask in another window.
    if (options.webOrigin !== undefined)
      auth.watch(() => {
        for (const { id } of auth.waiting()) void auth.allow(id);
      });
    const opening = await openDataFolder(home, data);
    dataLock = opening.lock;
    unguard = guard(guardedOf(home, data));
    const preferences = await PreferencesStore.open(
      data.preferences,
      home.localPreferences,
    );
    log =
      options.log ??
      createLogger({
        dir: home.logs,
        level: preferences.value("logging.level") as LogLevel,
        console: options.logToConsole !== false,
      });
    const logger = log;
    unsubscribeLevel = preferences.subscribe(() =>
      logger.setLevel(preferences.value("logging.level") as LogLevel),
    );
    logger.info("starting", { home: home.root, data: data.root });
    if (opening.moved !== undefined)
      logger.info("moved parts of your folder to their new names", {
        ...opening.moved,
      });
    const fence = await openFence();
    if (fence.on) logger.info("agents run inside the fence");
    else
      logger.warn("agents run without a fence, so they could answer for you", {
        why: fence.why,
      });
    providers = await ProviderHost.open({
      credentialsPath: home.credentials,
      deviceIdPath: home.deviceId,
      ownPath: home.ownProviders,
      builtin: [
        options.scripted === true
          ? createStubProvider({
              tokensPerSecond: options.stubTokensPerSecond ?? 60,
            })
          : createEchoProvider(),
      ],
      ...(options.extraProviders === undefined
        ? {}
        : { extra: options.extraProviders }),
      log,
    });
    // Before the conversations open: an unfinished turn may ask a model at once.
    const signIns = providers;
    const activity = await ActivityLog.open(home.activity, log);
    const { subscriptions, spending } = await openMeters({
      home,
      providers: signIns,
      preferences,
      activity,
      log,
    });
    const extras = new ExtraModelChoice(signIns.models, (kind) =>
      String(
        preferences.value(
          kind === "image" ? "tools.imageModel" : "tools.decisionModel",
        ),
      ),
    );
    const pickerModels = () =>
      preferences.value("models.enabled") as readonly string[];
    const { background, learner } = smallModelChoices(
      {
        models: signIns.models,
        picker: pickerModels,
        isSubscription: (id) => signIns.isSubscription(id),
        builtin: signIns.defaultModel.provider,
      },
      (key) => String(preferences.value(key) ?? ""),
    );
    const readChoices = () =>
      Promise.all([extras, background, learner].map((item) => item.refresh()));
    await readChoices();
    extraModels.choice = extras;
    extraModels.picker = pickerModels;
    extraModels.background = () => background.chosen();
    const readCatalogs = () =>
      void signIns
        .refreshCatalogs()
        .then(readChoices)
        .catch((error: unknown) =>
          logger.warn("could not list the accounts' models", {
            error,
          }),
        );
    readCatalogs();
    signIns.onCredential = (id) => {
      subscriptions.forget(id);
      readCatalogs();
    };
    const secrets = await SecretStore.open(home.secrets, home.secretsKey);
    const rtk = new Rtk();
    const studioRoots = await firstRoots(
      [data.studioCode, home.studios],
      data.studioConfig,
      options.studios?.shipped,
    );
    conversation = await ConversationHost.open({
      secrets,
      studioRoots,
      workstationFolder: () => data.root,
      shorten: (command) =>
        preferences.value("tools.shortOutput") === false
          ? Promise.resolve(undefined)
          : rtk.rewrite(command),
      storagePath: data.durable,
      searchPath: home.search,
      meaningPath: home.meaning,
      hooksPath: home.hooks,
      commandsPath: home.commands,
      newComputer: opening.newComputer,
      models: providers.models,
      defaultModel: providers.defaultModel,
      subscriptions: () => subscriptions.line(),
      spending,
      stubToolLineDelayMs: options.stubToolLineDelayMs ?? 15,
      background: () => background.chosen(),
      decisions: extras,
      learning: () => preferences.value("coordinator.learning") !== false,
      learner: () => learner.chosen(),
      offers: () => preferences.value("learning.offers") !== false,
      reviews: () =>
        preferences.value("learning.review") as "off" | "daily" | "weekly",
      habits: () => ({
        promises: preferences.value("habits.promises") !== false,
        corrections: preferences.value("habits.corrections") !== false,
        failures: preferences.value("habits.failures") !== false,
      }),
      wholeHome: () => preferences.value("agents.wholeHome") === true,
      undo: () => preferences.value("undo.keep") !== false,
      versions: () => preferences.value("workstation.versions") === true,
      newConversation: () => ({
        model: String(preferences.value("models.defaultModel") ?? ""),
        thinking: String(preferences.value("models.defaultThinking") ?? "last"),
      }),
      helperModel: () => String(preferences.value("models.helpers") ?? ""),
      summaryModel: () => String(preferences.value("models.summaries") ?? ""),
      admin: {
        mode: () =>
          (preferences.value("coordinator.adminMode") as
            | AdminMode
            | undefined) ?? DEFAULT_ADMIN_MODE,
        getSettings: () => preferences.get().values,
        setSetting: async (key, value) => {
          await preferences.patch({
            revision: preferences.get().revision,
            set: { [key]: value },
          });
        },
      },
      runDefaults: () => ({
        autoCompaction: preferences.value("agent.autoCompaction") !== false,
        maxTurns: Number(preferences.value("agent.maxTurns")) || 0,
        retries: Number(preferences.value("agent.retries") ?? 3),
        compaction: {
          keepRecentTokens: Number(
            preferences.value("agent.compactionKeepRecent"),
          ),
          backgroundTokens: Number(
            preferences.value("agent.compactionBackground"),
          ),
        },
        context: {
          limit: Number(preferences.value("context.limit")) || 0,
          summarizeAt: Number(preferences.value("context.summarizeAt")) || 85,
        },
      }),
      workerLimits: () => ({
        atOnce: Number(preferences.value("agent.workersAtOnce")) || 0,
        minutes: Number(preferences.value("agent.taskMinutes")) || 0,
        tokens: Number(preferences.value("agent.taskTokens")) || 0,
      }),
      harness: () => harnessSettingsFrom((key) => preferences.value(key)),
      codemode: {
        memoryLimitBytes:
          Number(preferences.value("codemode.memoryLimit")) * 1024 * 1024,
        // 0 is no limit.
        timeoutMs:
          Number(preferences.value("codemode.timeout")) * 1000 ||
          Number.POSITIVE_INFINITY,
      },
      log,
      activity,
      workstationHome: data.root,
      machineHome: home.root,
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      ...(options.resume === false ? { resume: false } : {}),
    });
    const opened = conversation;
    extraModels.refusal = (conversation, model) =>
      opened.spending.refusal(model, { conversation });
    const media = await Media.open({
      path: home.media,
      refusal: (model, by) => opened.spending.refusal(model, by),
      spent: countsTo(spending, opened.background),
    });
    mediaTools.media = media;
    unlimit = preferences.subscribe(() => opened.spending.look());
    providers.attach({
      get: () => opened.models.model(),
      set: (model) => opened.models.setModel(model),
      thinking: () => opened.models.thinkingLevel(),
      setThinking: (level) => opened.models.setThinkingLevel(level),
      options: () => opened.models.modelOptions(),
      setOptions: (change) => opened.models.setModelOptions(change),
      forget: (providerId) => opened.models.forgetProvider(providerId),
    });
    await prunePicker(preferences, providers);
    await offerNewVersions(preferences, providers, log);
    await followConnections({
      preferences,
      providers,
      leaveBuiltin: () => opened.models.leaveBuiltin(),
      log,
    });
    scheduler = await openScheduler(data.schedules, opened, log);
    opened.runs.onEnded = (id, error) => void scheduler?.ended(id, error);
    scheduling.scheduler = scheduler;
    scheduling.workspace = () => opened.workspace();
    const webDist =
      options.webDist !== undefined && existsSync(options.webDist)
        ? options.webDist
        : undefined;
    if (options.webDist !== undefined && webDist === undefined) {
      log.warn(
        `no web build at ${options.webDist}; run \`mise run build\` to serve the web app`,
      );
    }
    const publicUrl = () => address.page;
    const sessionCookie = () =>
      sessionCookieName(resolve(home.root), resolve(homedir(), ".workstation"));
    await clearBuilds(home.sandboxes);
    const studios = await StudioHost.open({
      roots: studioRoots,
      scheduler,
      providers,
      secrets,
      home: data.studioCode,
      older: home.studios,
      data: data.studioData,
      sandboxes: home.sandboxes,
      saves: home.studioSaves,
      yeses: opened.env.yeses,
      config: data.studioConfig,
      conversations: opened,
      media,
      log,
      ...options.studios,
    });
    studioHost = studios;
    studioTools.host = studios;
    // A studio's screen opens in the web app, as someone signed in for that long only.
    if (webDist !== undefined || options.webOrigin !== undefined)
      studioTools.visit = visitor(
        auth,
        () => address.lasting,
        sessionCookie,
        publicUrl,
      );
    const usageDays = await UsageDays.open(home.usageDays, async () => {
      const { total, models } = await opened.usage.usage();
      return { tokens: total.totalTokens, cost: total.cost, models };
    });
    begun.push(() => usageDays.close());
    // Athena's admin_usage reads the daily totals too.
    if (admin.ops !== undefined)
      admin.ops.usageDays = (count) => usageDays.list(count);
    const widgets = await WidgetHost.open({
      data,
      yeses: home.widgets,
      conversations: opened,
      fromStudios: () =>
        studios
          .list()
          .studios.flatMap(({ enabled, widgets }) =>
            enabled ? (widgets ?? []) : [],
          ),
      log,
      watch: options.studios?.watch !== false,
    });
    begun.push(() => widgets.close());
    widgetTools.host = widgets;
    const terminals = new Terminals();
    const updates = new Updates(home);
    const backups = new Backups(home, data.root, preferences);
    // The owner's own Core; tests and previews have a machine folder of their own.
    const own =
      options.home === undefined && process.env.WORKSTATION_HOME === undefined;
    const loginStart = ownLoginStart(own);
    void loginStart
      .refresh()
      .catch((error: unknown) =>
        log.warn("could not renew the login service", { error }),
      );
    const load = new LoadHistory();
    begun.push(
      () => load.close(),
      () => updates.close(),
      () => backups.close(),
      () => previews?.close(),
    );
    load.start();
    if (own) {
      updates.start();
      let channel = preferences.value("updates.channel");
      preferences.subscribe(() => {
        const next = preferences.value("updates.channel");
        if (next === channel) return;
        channel = next;
        void updates.check();
      });
    }
    // A copy is for trying a change: it does nothing by itself, and has no previews of its own.
    if (COPY === undefined) backups.start();
    const previews =
      COPY === undefined
        ? new Previews({
            home,
            data: data.root,
            projects: () =>
              conversation?.store.state.projects.flatMap(
                ({ folders }) => folders,
              ) ?? [],
            auth,
            port: () => address.port,
            log,
          })
        : undefined;
    await previews?.open();
    if (admin.ops !== undefined && previews !== undefined)
      admin.ops.previews = { list: previews, page: publicUrl };
    const handler = createHandler({
      load,
      updates,
      backups,
      loginStart,
      machineHome: home.root,
      folders: async () => ({
        folder: data.root,
        nextFolder: (
          await resolveDataFolder(
            home,
            userHome,
            options.data ?? process.env.WORKSTATION_DATA,
          )
        ).root,
      }),
      logs: home.logs,
      studios,
      widgets,
      prompts: new PromptShelf(data.prompts),
      previews,
      usageDays,
      subscriptions,
      spending,
      extras,
      media,
      background,
      terminals,
      secrets,
      rtk,
      auth,
      conversation,
      providers,
      preferences,
      scheduler,
      webDist,
      address,
      sessionCookie,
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
    await address.listen(options.port ?? DEFAULT_PORT, handler);
    await address.showPage(webIsOn(home.root), options.pagePort);
    const { url } = address;
    const discovery: Discovery = {
      pid: process.pid,
      url,
      startedAt: new Date().toISOString(),
      protocol: PROTOCOL_VERSION,
      page: address.page,
    };
    for (const path of [home.running, home.discovery])
      await writePrivateFile(path, `${JSON.stringify(discovery, null, 2)}\n`);
    activity.add({ at: Date.now(), kind: "started", title: "Workstation" });
    if (COPY === undefined) await scheduler.start();
    const endSweep =
      COPY === undefined
        ? sweepArchives(
            opened,
            () => Number(preferences.value("conversations.archiveDays")) || 0,
            log,
          )
        : undefined;
    const providerHost = providers;
    const runningScheduler = scheduler;
    let closing: Promise<void> | undefined;
    return {
      url,
      home,
      data,
      unused: () => address.use.unused(UNUSED_MS),
      loginLink: () => `${publicUrl()}/login?code=${auth.issueCode().code}`,
      drain: async (timeoutMs) => {
        // Scheduled messages wait for the next Core: none starts while this one drains.
        await runningScheduler.close();
        scheduling.scheduler = undefined;
        return opened.runs.drain(timeoutMs);
      },
      close: () => {
        closing ??= (async () => {
          endSweep?.();
          await previews?.close();
          load.close();
          widgets.close();
          updates.close();
          backups.close();
          await terminals.closeAll();
          usageDays.close();
          await address.close();
          await runningScheduler.close();
          scheduling.scheduler = undefined;
          studioTools.host = undefined;
          widgetTools.host = undefined;
          studioTools.visit = undefined;
          await studios.close();
          providerHost.close();
          await opened.close();
          await subscriptions.close();
          await spending.close();
          await activity.close();
          await auth.flush();
          await removeFile(home.discovery);
          await removeFile(home.running);
          dataLock?.release();
          lock.release();
          unsubscribeLevel();
          unguard();
          unlimit();
          logger.info("stopped");
          if (options.log === undefined) logger.close();
        })();
        return closing;
      },
    };
  } catch (error) {
    for (const end of begun)
      try {
        await end();
      } catch {
        // The others end all the same, and `error` is what went wrong.
      }
    await address.close();
    await studioHost?.close().catch(() => {});
    await scheduler?.close().catch(() => {});
    scheduling.scheduler = undefined;
    providers?.close();
    await conversation?.close().catch(() => {});
    dataLock?.release();
    lock.release();
    unsubscribeLevel();
    unguard();
    unlimit();
    log.error("failed to start", { error });
    if (options.log === undefined) log.close();
    throw error;
  }
}
