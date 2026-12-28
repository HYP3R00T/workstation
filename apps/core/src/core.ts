// Starting and stopping Core: the lock, the conversation, the web address and the discovery file.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { PROTOCOL_VERSION } from "@workstation/protocol";
import { admin } from "./agent/builtins/admin/ops.ts";
import {
  extraModels,
  mediaTools,
  type Scheduler,
  scheduling,
  studioTools,
  visitor,
} from "./agent/builtins/kernel.ts";
import { Rtk } from "./agent/tools/rtk.ts";
import { firstRoots } from "./apps/studios/brings.ts";
import { clearBuilds } from "./apps/studios/builds.ts";
import { StudioHost } from "./apps/studios/host.ts";
import { restingAfter } from "./apps/studios/rest.ts";
import { heldLog } from "./base/logging/held.ts";
import {
  createLogger,
  type Logger,
  type LogLevel,
  silentLogger,
} from "./base/logging/logger.ts";
import { PreferencesStore } from "./base/preferences/store.ts";
import { PromptShelf } from "./base/prompts/saved.ts";
import { SecretStore } from "./base/secrets/store.ts";
import { DEFAULT_PORT, originAt } from "./base/shared/address.ts";
import { inBackground } from "./base/shared/in-background.ts";
import {
  dataUserHome,
  emptyStaging,
  guardedOf,
  prepareHome,
  removeFile,
  resolveDataFolder,
  resolveHome,
  writePrivateFile,
} from "./base/storage/home.ts";
import { openDataFolder } from "./base/storage/layout.ts";
import { acquireLock } from "./base/storage/lock.ts";
import { webIsOn } from "./base/storage/web-switch.ts";
import { findNativePicker } from "./computer/files/native-picker.ts";
import { findPathOpener } from "./computer/files/open-path.ts";
import { Terminals } from "./computer/files/terminals.ts";
import { Backups } from "./computer/machine/backups.ts";
import { LoadHistory } from "./computer/machine/load.ts";
import { ownLoginStart } from "./computer/machine/login-start.ts";
import { Updates } from "./computer/machine/updates.ts";
import { ActivityLog } from "./conversation/activity-log.ts";
import { sweepArchives } from "./conversation/archive-sweep.ts";
import { followed } from "./conversation/followed.ts";
import { ConversationHost } from "./conversation/host.ts";
import type { CoreOptions, Discovery, RunningCore } from "./core-types.ts";
import { createHandler } from "./http/handler.ts";
import { Address } from "./http/listen.ts";
import { CLAUDE_CODE } from "./models/claude-code/models.ts";
import {
  followAccount,
  followMode,
  openClaudeCode,
} from "./models/claude-code/open.ts";
import { PlanWatch } from "./models/claude-code/plan-watch.ts";
import { countsTo, Media } from "./models/media/media.ts";
import { smallModelChoices } from "./models/providers/background.ts";
import { createEchoProvider } from "./models/providers/echo.ts";
import { ExtraModelChoice } from "./models/providers/extra-models.ts";
import { ProviderHost } from "./models/providers/host.ts";
import {
  followConnections,
  offerNewVersions,
  prunePicker,
} from "./models/providers/picker.ts";
import { createStubProvider } from "./models/scripted/provider.ts";
import { UsageDays } from "./models/usage/days.ts";
import { openMeters } from "./models/usage/open.ts";
import { Auth, sessionCookieName } from "./safety/auth/auth.ts";
import { openFence } from "./safety/fence/fence.ts";
import { guard } from "./safety/fence/guard.ts";
import { room } from "./safety/fence/room.ts";
import { Shares } from "./safety/fence/shares.ts";
import { openScheduler } from "./scheduler.ts";
import { openShown } from "./shown.ts";

export type { CoreOptions, Discovery, RunningCore } from "./core-types.ts";

export async function startCore(
  options: CoreOptions = {},
): Promise<RunningCore> {
  const home = resolveHome(options.home);
  // Everything Core creates, Durable's storage included, is owner-only.
  process.umask(0o077);
  await prepareHome(home);
  const userHome = options.userHome ?? dataUserHome(home);
  const wanted = options.data ?? process.env.WORKSTATION_DATA;
  const data = await resolveDataFolder(home, userHome, wanted);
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
  const early = heldLog();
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
      log: early,
    });
    // Workstation Dev signs every browser in by itself, so there is nothing to ask in another window.
    if (options.webOrigin !== undefined)
      auth.watch(() => {
        for (const { id } of auth.waiting())
          inBackground(auth.allow(id), log, "let a browser in");
      });
    const opening = await openDataFolder(home, data, early);
    dataLock = opening.lock;
    unguard = guard(guardedOf(home, data));
    const preferences = await PreferencesStore.open(
      data.preferences,
      home.localPreferences,
      early,
    );
    log =
      options.log ??
      createLogger({
        dir: home.logs,
        level: preferences.value("logging.level") as LogLevel,
        console: options.logToConsole !== false,
      });
    const logger = log;
    early.passTo(log);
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
    await room.open({
      root: home.root,
      limits: () => ({
        on: preferences.value("limits.on") === true,
        memory: Number(preferences.value("limits.memory")),
        threads: Number(preferences.value("limits.threads")),
        studio: Number(preferences.value("studios.memory")),
      }),
      shares: new Shares(home.limits, log),
      log,
    });
    begun.push(
      preferences.subscribe(() => room.changed()),
      () => room.close(),
    );
    const rtk = new Rtk(() => preferences.value("tools.shortOutput") !== false);
    inBackground(rtk.status(), log, "look for rtk");
    const shorten = (command: string) => rtk.rewrite(command);
    const { claude, mode } = await openClaudeCode({
      folder: home.claudeCode,
      shared: home.staging,
      accounts: home.claudeAccounts,
      preferences,
      shorten,
      env: options.claudeEnv,
      log,
    });
    begun.push(() => claude.close());
    providers = await ProviderHost.open({
      claude: {
        provider: claude.provider,
        mode,
        onPlan: () => claude.program.onPlan(),
      },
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
    const pickerModels = () =>
      mode.claude
        ? mode.picker
        : (preferences.value("models.enabled") as readonly string[]);
    const planWatch = new PlanWatch({
      program: claude.program,
      preferences,
      activity,
      log,
    });
    const { subscriptions, spending } = await openMeters({
      home,
      providers: signIns,
      preferences,
      activity,
      picker: pickerModels,
      claude: planWatch,
      log,
    });
    planWatch.meters = subscriptions;
    const extras = new ExtraModelChoice(signIns.models, (kind) =>
      String(
        preferences.value(
          kind === "image" ? "tools.imageModel" : "tools.decisionModel",
        ),
      ),
    );
    const { background, learner } = smallModelChoices(
      {
        models: signIns.models,
        picker: pickerModels,
        isSubscription: (id) => signIns.isSubscription(id),
        builtin: signIns.defaultModel.provider,
        mine: (setting) => mode.ref(setting),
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
      inBackground(
        signIns.refreshCatalogs().then(readChoices),
        logger,
        "list the accounts' models",
      );
    readCatalogs();
    signIns.onCredential = (id) => {
      subscriptions.forget(id);
      readCatalogs();
    };
    const secrets = await SecretStore.open(home.secrets, home.secretsKey);
    const studioRoots = await firstRoots(
      [data.studioCode, home.studios],
      data.studioConfig,
      log,
    );
    conversation = await ConversationHost.open({
      secrets,
      studioRoots,
      workstationFolder: () => data.root,
      shorten,
      shortenNote: () => rtk.note(),
      claude: { code: claude, mode, plans: planWatch },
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
      stubToolLineDelayMs:
        options.scripted === true
          ? (options.stubToolLineDelayMs ?? 15)
          : undefined,
      background: () => background.chosen(),
      decisions: extras,
      learner: () => learner.chosen(),
      ...followed(preferences, mode),
      log,
      activity,
      workstationHome: data.root,
      machineHome: home.root,
      ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
      ...(options.resume === false ? { resume: false } : {}),
    });
    const opened = conversation;
    planWatch.onNews = () => opened.store.publish();
    extraModels.refusal = (conversation, model) =>
      opened.spending.refusal(model, { conversation });
    const media = await Media.open({
      path: home.media,
      refusal: (model, by) => opened.spending.refusal(model, by),
      spent: countsTo(spending, opened.background),
    });
    mediaTools.media = media;
    unlimit = preferences.subscribe(() => opened.spending.look());
    begun.push(
      followMode(preferences, mode, logger, async () => {
        await readChoices();
        await signIns.modeChanged();
        opened.store.publish();
      }),
      followAccount(preferences, (from, to) => {
        subscriptions.swap(CLAUDE_CODE, from, to);
        planWatch.changed();
        inBackground(
          signIns.modeChanged(),
          logger,
          "show the models of the other account",
        );
      }),
    );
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
    const runningScheduler = await openScheduler(data.schedules, opened, log);
    scheduler = runningScheduler;
    claude.tellCutOff();
    opened.runs.onEnded = (id, error) =>
      inBackground(
        runningScheduler.ended(id, error),
        logger,
        "note how a scheduled run ended",
      );
    scheduling.scheduler = scheduler;
    scheduling.workspace = () => opened.workspace();
    const webDist =
      options.webDist !== undefined && existsSync(options.webDist)
        ? options.webDist
        : undefined;
    if (options.webDist !== undefined && webDist === undefined) {
      log.warn(
        `no web build at ${options.webDist}; run \`pnpm --filter @workstation/web build\` to serve the web app`,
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
      rest: restingAfter(
        () => Number(preferences.value("studios.restMinutes")) || 0,
      ),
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
    const usageDays = await UsageDays.open(home.usageDays, log, async () => {
      const { total, models } = await opened.usage.usage();
      return { tokens: total.totalTokens, cost: total.cost, models };
    });
    begun.push(() => usageDays.close());
    const { answers } = opened.env.record;
    usageDays.helpersFrom = () => (answers.helped ? answers.since : undefined);
    opened.answers.onHelpers = (tokens) =>
      subscriptions.spent(CLAUDE_CODE, tokens);
    opened.history.settings = () => preferences.get().values;
    begun.push(preferences.subscribe(() => opened.history.look()));
    // Athena's trace (usage) reads the daily totals too.
    if (admin.ops !== undefined)
      admin.ops.usageDays = (count) => usageDays.list(count);
    const shown = await openShown({
      data,
      yeses: home.widgets,
      conversations: opened,
      studios,
      log,
      watch: options.studios?.watch !== false,
    });
    begun.push(() => shown.close());
    const terminals = new Terminals();
    const updates = new Updates(home, log);
    const backups = new Backups(home, data.root, preferences);
    // The owner's own Core; tests and Workstation Dev have a machine folder of their own.
    const own =
      options.home === undefined && process.env.WORKSTATION_HOME === undefined;
    const loginStart = ownLoginStart(own);
    inBackground(loginStart.refresh(), log, "renew the login service");
    room.tidies(() => opened.pages.tidy());
    room.finds((whose) => opened.projects.whose(whose));
    room.onEnded = () =>
      activity.add({
        at: Date.now(),
        kind: "memory",
        title: "A program was ended",
        text: "Agents and studios had used all the memory they may. The rest goes on.",
      });
    const load = new LoadHistory();
    begun.push(
      () => load.close(),
      () => updates.close(),
      () => backups.close(),
    );
    load.start();
    if (own) {
      updates.start();
      updates.follow(preferences);
    }
    backups.start();
    const handler = createHandler({
      load,
      updates,
      backups,
      loginStart,
      machineHome: home.root,
      folders: async () => ({
        folder: data.root,
        nextFolder: (await resolveDataFolder(home, userHome, wanted)).root,
      }),
      logs: home.logs,
      studios,
      widgets: shown.widgets,
      artifacts: shown.artifacts,
      prompts: new PromptShelf(data.prompts),
      usageDays,
      subscriptions,
      spending,
      extras,
      media,
      claudeCode: claude.program,
      connections: claude.connections,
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
    await scheduler.start();
    const endSweep = sweepArchives(
      opened,
      () => Number(preferences.value("conversations.archiveDays")) || 0,
      log,
    );
    const providerHost = providers;
    let closing: Promise<void> | undefined;
    return {
      url,
      home,
      data,
      log,
      loginLink: () => `${publicUrl()}/login?code=${auth.issueCode().code}`,
      drain: async (timeoutMs) => {
        // Scheduled messages wait for the next Core: none starts while this one drains.
        await runningScheduler.close();
        scheduling.scheduler = undefined;
        return opened.runs.drain(timeoutMs);
      },
      close: () => {
        closing ??= (async () => {
          endSweep();
          load.close();
          shown.close();
          updates.close();
          backups.close();
          await terminals.closeAll();
          usageDays.close();
          await address.close();
          await runningScheduler.close();
          scheduling.scheduler = undefined;
          studioTools.host = undefined;
          studioTools.visit = undefined;
          await studios.close();
          providerHost.close();
          await claude.close();
          await opened.close();
          await subscriptions.close();
          await spending.close();
          await room.close();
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
