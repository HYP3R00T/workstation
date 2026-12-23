// Starting and stopping Core: the lock, the conversation, the web address and the discovery file.

import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
} from "@workstation/protocol/settings";
import { Auth, sessionCookieName } from "./auth/auth.ts";
import { admin } from "./builtins/admin/ops.ts";
import {
  extraModels,
  type Scheduler,
  scheduling,
  studioTools,
  widgetTools,
} from "./builtins/kernel.ts";
import { ActivityLog } from "./conversation/activity-log.ts";
import { harnessSettingsFrom } from "./conversation/harness-settings.ts";
import { ConversationHost } from "./conversation/host.ts";
import type { Provider } from "./engine/ai.ts";
import { openFence } from "./fence/fence.ts";
import { guard } from "./fence/guard.ts";
import { findNativePicker, type NativePicker } from "./files/native-picker.ts";
import { findPathOpener, type PathOpener } from "./files/open-path.ts";
import { Terminals } from "./files/terminals.ts";
import { createHandler } from "./http/handler.ts";
import { serveSockets } from "./http/web-socket.ts";
import {
  createLogger,
  type Logger,
  type LogLevel,
  silentLogger,
} from "./logging/logger.ts";
import { Updates } from "./machine/about.ts";
import { Backups } from "./machine/backups.ts";
import { LoadHistory } from "./machine/load.ts";
import { ownLoginStart } from "./machine/login-start.ts";
import { PreferencesStore } from "./preferences/store.ts";
import { BackgroundChoice } from "./providers/background.ts";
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
import {
  type DataFolder,
  dataUserHome,
  guardedOf,
  type Home,
  prepareHome,
  removeFile,
  resolveDataFolder,
  resolveHome,
  writePrivateFile,
} from "./storage/home.ts";
import { openDataFolder } from "./storage/layout.ts";
import { acquireLock } from "./storage/lock.ts";
import { firstRoots } from "./studios/brings.ts";
import { clearBuilds } from "./studios/build.ts";
import { StudioHost, type StudioTiming } from "./studios/host.ts";
import { Rtk } from "./tools/rtk.ts";
import { UsageDays } from "./usage/days.ts";
import { Subscriptions } from "./usage/subscriptions.ts";
import { WidgetHost } from "./widgets/host.ts";

export const DEFAULT_PORT = 7431;
/** Core listens on loopback only. */
const HOST = "127.0.0.1";

export type CoreOptions = {
  /** The machine folder: `~/.workstation` unless given (or `WORKSTATION_HOME`). */
  home?: string;
  /** The owner's folder, over `WORKSTATION_DATA` and the machine's setting. */
  data?: string;
  /** How studios are watched and started again: for tests. */
  studios?: StudioTiming;
  /** 0 picks a free port. */
  port?: number;
  /** The built web app to serve; leave out when the web dev server serves it. */
  webDist?: string;
  /** The web dev server's origin, which proxies to Core, such as `http://127.0.0.1:5173`. */
  webOrigin?: string;
  /** Start with the scripted stub model instead of the echo model: for tests and trying the interface. */
  scripted?: boolean;
  stubTokensPerSecond?: number;
  stubToolLineDelayMs?: number;
  /** More model providers, for tests. */
  extraProviders?: readonly Provider[];
  /** Where Core logs; by default ~/.workstation/logs/core.log and the terminal. */
  log?: Logger;
  /** With the default log, also print to the terminal. Default true. */
  logToConsole?: boolean;
  /** This computer's file picker; found on the machine unless given. `null` turns it off (tests). */
  picker?: NativePicker | null;
  /** Opens paths in the file manager; found on the machine unless given. `null` turns it off (tests). */
  opener?: PathOpener | null;
  /** The home folder skills are looked for in; the owner's own unless given (tests). */
  userHome?: string;
  /** Continue turns the last process left unfinished. On unless false (a preview on a copy of the data). */
  resume?: boolean;
};

export type Discovery = {
  pid: number;
  url: string;
  startedAt: string;
  protocol: number;
};

export type RunningCore = {
  readonly url: string;
  readonly home: Home;
  readonly data: DataFolder;
  /** A fresh one-time login link. */
  loginLink(): string;
  /** Stops new turns and waits for running ones to end, at most `timeoutMs`; returns those still running. */
  drain(timeoutMs: number): Promise<number[]>;
  close(): Promise<void>;
};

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
  // One Core per owner's folder too: two machine folders may name the same one.
  let dataLock: ReturnType<typeof acquireLock> | undefined;
  let conversation: ConversationHost | undefined;
  let scheduler: Scheduler | undefined;
  let studioHost: StudioHost | undefined;
  let providers: ProviderHost | undefined;
  let server: Server | undefined;
  let log: Logger = silentLogger;
  let unsubscribeLevel = () => {};
  let unguard = () => {};
  try {
    const auth = await Auth.open({
      tokenPath: home.token,
      sessionsPath: home.sessions,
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
    const subscriptions = await Subscriptions.open({
      path: home.subscriptions,
      models: signIns.models,
      picker: () => preferences.value("models.enabled"),
      switchAt: () => Number(preferences.value("usage.switchAt")),
      onSwitch: (from, to, why) =>
        activity.add({
          at: Date.now(),
          kind: "switch",
          title: from,
          model: to,
          text: why,
        }),
      isSubscription: (id) => signIns.isSubscription(id),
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
    const background = new BackgroundChoice({
      models: signIns.models,
      setting: () => preferences.value("models.background") as string,
      picker: pickerModels,
      isSubscription: (id) => signIns.isSubscription(id),
      builtin: signIns.defaultModel.provider,
    });
    const readChoices = () =>
      Promise.all([extras.refresh(), background.refresh()]);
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
      hooksPath: home.hooks,
      commandsPath: home.commands,
      newComputer: opening.newComputer,
      models: providers.models,
      defaultModel: providers.defaultModel,
      subscriptions: () => subscriptions.line(),
      stubToolLineDelayMs: options.stubToolLineDelayMs ?? 15,
      background: () => background.chosen(),
      decisions: extras,
      learning: () => preferences.value("coordinator.learning") !== false,
      habits: () => ({
        promises: preferences.value("habits.promises") !== false,
        corrections: preferences.value("habits.corrections") !== false,
        failures: preferences.value("habits.failures") !== false,
      }),
      undo: () => preferences.value("undo.keep") !== false,
      versions: () => preferences.value("workstation.versions") === true,
      newConversation: () => ({
        model: String(preferences.value("models.defaultModel") ?? ""),
        thinking: String(preferences.value("models.defaultThinking") ?? "last"),
      }),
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
    let url = "";
    const webDist =
      options.webDist !== undefined && existsSync(options.webDist)
        ? options.webDist
        : undefined;
    if (options.webDist !== undefined && webDist === undefined) {
      log.warn(
        `no web build at ${options.webDist}; run \`mise run build\` to serve the web app`,
      );
    }
    const origins = () => {
      const port = new URL(url).port;
      const own = [`http://${HOST}:${port}`, `http://localhost:${port}`];
      return options.webOrigin === undefined
        ? own
        : [...own, options.webOrigin];
    };
    const publicUrl = () => options.webOrigin ?? url;
    const sessionCookie = () =>
      sessionCookieName(resolve(home.root), resolve(homedir(), ".workstation"));
    await clearBuilds(data.studioData);
    const studios = await StudioHost.open({
      roots: studioRoots,
      scheduler,
      providers,
      secrets,
      home: data.studioCode,
      older: home.studios,
      data: data.studioData,
      config: data.studioConfig,
      conversations: opened,
      log,
      ...options.studios,
    });
    studioHost = studios;
    studioTools.host = studios;
    // A studio's screen opens in the web app, as someone signed in for that long only.
    if (webDist !== undefined || options.webOrigin !== undefined)
      studioTools.visit = async () => {
        const session = await auth.redeem(
          auth.issueCode().code,
          "An agent looking at a studio",
        );
        if (!session.ok) throw new Error("Could not sign in to Workstation.");
        return {
          url: publicUrl(),
          cookie: { name: sessionCookie(), value: session.session },
          leave: () => auth.revoke(session.id),
        };
      };
    const usageDays = await UsageDays.open(home.usageDays, async () => {
      const { total, models } = await opened.usage.usage();
      return { tokens: total.totalTokens, cost: total.cost, models };
    });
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
    widgetTools.host = widgets;
    const terminals = new Terminals();
    const updates = new Updates(home.core);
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
    load.start();
    if (own) updates.start();
    backups.start();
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
      usageDays,
      subscriptions,
      extras,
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
      origins,
      publicUrl,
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
    const http = createServer((req, res) => void handler(req, res));
    const sockets = serveSockets(http, handler);
    server = http;
    await new Promise<void>((resolve, reject) => {
      http.once("error", reject);
      http.listen(options.port ?? DEFAULT_PORT, HOST, () => resolve());
    });
    url = `http://${HOST}:${(http.address() as AddressInfo).port}`;
    const discovery: Discovery = {
      pid: process.pid,
      url,
      startedAt: new Date().toISOString(),
      protocol: 1,
    };
    for (const path of [home.running, home.discovery])
      await writePrivateFile(path, `${JSON.stringify(discovery, null, 2)}\n`);
    activity.add({ at: Date.now(), kind: "started", title: "Workstation" });
    await scheduler.start();
    // Archived conversations older than Preferences' days are deleted: once now, then every hour.
    const sweepArchives = () =>
      void opened.conversations
        .deleteExpiredArchives(
          Number(preferences.value("conversations.archiveDays")) || 0,
        )
        .catch((error: unknown) =>
          log.warn("could not sweep archived conversations", {
            error: String(error),
          }),
        );
    sweepArchives();
    const archiveSweep = setInterval(sweepArchives, 60 * 60 * 1000);
    archiveSweep.unref();
    const providerHost = providers;
    const runningScheduler = scheduler;
    let closing: Promise<void> | undefined;
    return {
      url,
      home,
      data,
      loginLink: () => `${publicUrl()}/login?code=${auth.issueCode().code}`,
      drain: async (timeoutMs) => {
        // Scheduled messages wait for the next Core: none starts while this one drains.
        await runningScheduler.close();
        scheduling.scheduler = undefined;
        return opened.runs.drain(timeoutMs);
      },
      close: () => {
        closing ??= (async () => {
          clearInterval(archiveSweep);
          load.close();
          widgets.close();
          updates.close();
          backups.close();
          await terminals.closeAll();
          usageDays.close();
          sockets.closeAll();
          http.closeAllConnections();
          await new Promise<void>((resolve) => http.close(() => resolve()));
          await runningScheduler.close();
          scheduling.scheduler = undefined;
          studioTools.host = undefined;
          widgetTools.host = undefined;
          studioTools.visit = undefined;
          await studios.close();
          providerHost.close();
          await opened.close();
          await subscriptions.close();
          await activity.close();
          await auth.flush();
          await removeFile(home.discovery);
          await removeFile(home.running);
          dataLock?.release();
          lock.release();
          unsubscribeLevel();
          unguard();
          logger.info("stopped");
          if (options.log === undefined) logger.close();
        })();
        return closing;
      },
    };
  } catch (error) {
    server?.close();
    await studioHost?.close().catch(() => {});
    await scheduler?.close().catch(() => {});
    scheduling.scheduler = undefined;
    providers?.close();
    await conversation?.close().catch(() => {});
    dataLock?.release();
    lock.release();
    unsubscribeLevel();
    unguard();
    log.error("failed to start", { error });
    if (options.log === undefined) log.close();
    throw error;
  }
}
