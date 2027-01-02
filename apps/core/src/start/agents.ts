// Fourth step: the conversations, where agents run, with what their tools reach: sound, and the schedules.
import {
  extraModels,
  mediaTools,
  otherPrograms,
  scheduling,
} from "../agent/builtins/kernel.ts";
import { firstRoots } from "../apps/studios/exchange/brings.ts";
import { inBackground } from "../base/shared/in-background.ts";
import {
  OtherPrograms,
  readersFor,
} from "../computer/other-programs/library.ts";
import { Marks } from "../computer/other-programs/marks.ts";
import { followed } from "../conversation/followed.ts";
import { ConversationHost } from "../conversation/host.ts";
import { ownModels } from "../conversation/workspace/own-models.ts";
import type { CoreOptions } from "../core-types.ts";
import { CLAUDE_CODE } from "../models/claude-code/models.ts";
import { follow } from "../models/claude-code/open.ts";
import { countsTo, Media } from "../models/media/media.ts";
import { Speech } from "../models/media/speech.ts";
import {
  followConnections,
  offerNewVersions,
  prunePicker,
} from "../models/providers/picker.ts";
import type { Closing } from "./closing.ts";
import type { Models } from "./models.ts";
import { openScheduler } from "./scheduler.ts";
import type { Stores } from "./stores.ts";

export type Agents = Awaited<ReturnType<typeof openAgents>>;

export async function openAgents(
  options: CoreOptions,
  stores: Stores,
  models: Models,
  closing: Closing,
) {
  const { home, data, preferences, log } = stores;
  // The studios' own skills, agents and hooks count from the first turn on.
  const studioRoots = await firstRoots(
    [data.studioCode, home.studios],
    data.studioConfig,
    log,
  );
  const conversations = await openConversations(options, stores, models, {
    studioRoots,
  });
  closing.add("close the conversations", () => conversations.close());
  // Claude Code lets go of what still runs, to go on with it later. It must do so before the conversations stop it.
  models.claudeEndsNow();

  const { spending, background } = conversations;
  models.planWatch.onNews = () => conversations.store.publish();
  models.planWatch.chosen = (provider, account) =>
    conversations.store.state.conversations.some(
      (item) => item.archived !== true && item.accounts?.[provider] === account,
    );
  extraModels.refusal = (conversation, model) =>
    spending.refusal(model, { conversation });
  const speech = new Speech(home.speech);
  closing.add("stop the speech model", () => speech.close());
  const media = await Media.open({
    path: home.media,
    speech,
    refusal: (model, by) => spending.refusal(model, by),
    spent: countsTo(models.spending, background),
  });
  mediaTools.media = media;
  otherPrograms.library = new OtherPrograms(
    readersFor(data.imports, options.userHome),
  );
  otherPrograms.marks = new Marks(home.otherPrograms, log);
  otherPrograms.imports = data.imports;
  closing.add(
    "stop following the spending limits",
    preferences.subscribe(() => spending.look()),
  );
  await joinModels(stores, models, conversations, closing);

  const scheduler = await openScheduler(data.schedules, conversations, log);
  const schedulerEndsNow = closing.add("stop the schedules", async () => {
    await scheduler.close();
    scheduling.scheduler = undefined;
  });
  models.claude.tellCutOff();
  conversations.runs.onEnded = (id, error) =>
    inBackground(
      scheduler.ended(id, error),
      log,
      "note how a scheduled run ended",
    );
  conversations.answerLog.onAnswered = (id, text) =>
    scheduler.answered(id, text);
  // A studio's own come and go with the studio.
  conversations.projects.onDeleted = ({ id, sections, conversations: its }) =>
    inBackground(
      scheduler.removeWhere(
        ({ studio, where, when }) =>
          studio === undefined &&
          ((where.kind === "conversation"
            ? its.has(where.conversationId)
            : sections.has(where.sectionId ?? "")) ||
            (when.kind === "github" && when.projectId === id)),
      ),
      log,
      "delete the schedules of a deleted project",
    );
  scheduling.scheduler = scheduler;
  scheduling.workspace = () => conversations.workspace();
  return {
    conversations,
    studioRoots,
    media,
    scheduler,
    /** Has the schedules stop before all that opened until then. */
    schedulerEndsNow,
  };
}

function openConversations(
  options: CoreOptions,
  { home, data, newComputer, preferences, secrets, activity, log }: Stores,
  models: Models,
  { studioRoots }: { studioRoots: Awaited<ReturnType<typeof firstRoots>> },
): Promise<ConversationHost> {
  const { rtk, claude, planWatch, providers } = models;
  return ConversationHost.open({
    secrets,
    studioRoots,
    workstationFolder: () => data.root,
    shorten: (command) => rtk.rewrite(command),
    shortenNote: () => rtk.note(),
    claude: { code: claude, plans: planWatch },
    storagePath: data.durable,
    searchPath: home.search,
    meaningPath: home.meaning,
    hooksPath: home.hooks,
    commandsPath: home.commands,
    newComputer,
    models: providers.models,
    defaultModel: providers.defaultModel,
    upToDate: (state) =>
      ownModels(state, preferences, providers.models, providers.defaultModel),
    subscriptions: () => models.subscriptions.line(),
    spending: models.spending,
    stubToolLineDelayMs:
      options.scripted === true
        ? (options.stubToolLineDelayMs ?? 15)
        : undefined,
    background: () => models.background.chosen(),
    decisions: models.extras,
    learner: () => models.learner.chosen(),
    ...followed(preferences),
    log,
    activity,
    workstationHome: data.root,
    machineHome: home.root,
    ...(options.userHome === undefined ? {} : { userHome: options.userHome }),
    ...(options.resume === false ? { resume: false } : {}),
  });
}

/** The models follow what the owner picks, and the conversations what is there to pick. */
async function joinModels(
  { preferences, log }: Stores,
  { usual, providers, subscriptions, planWatch, choose }: Models,
  { models, store }: ConversationHost,
  closing: Closing,
): Promise<void> {
  usual.model = () => models.defaults(store.state).model;
  closing.add(
    "stop following the default model",
    follow(preferences, "models.defaultModel", () => {
      store.publish();
      inBackground(providers.changed(), log, "show the new default model");
    }),
  );
  closing.add(
    "stop following where Claude Code is",
    follow(preferences, "claudeCode.command", () =>
      inBackground(
        choose().then(() => providers.changed()),
        log,
        "look for Claude Code again",
      ),
    ),
  );
  closing.add(
    "stop following the account",
    follow(preferences, "claudeCode.account", (from, to) => {
      subscriptions.swap(CLAUDE_CODE, from, to);
      planWatch.changed();
      inBackground(
        providers.changed(),
        log,
        "show the models of the other account",
      );
    }),
  );
  providers.attach({
    get: () => models.model(),
    set: (model) => models.setModel(model),
    thinking: () => models.thinkingLevel(),
    setThinking: (level) => models.setThinkingLevel(level),
    options: () => models.modelOptions(),
    setOptions: (change) => models.setModelOptions(change),
    forget: (providerId) => models.forgetProvider(providerId),
  });
  await prunePicker(preferences, providers);
  await offerNewVersions(preferences, providers, log);
  await followConnections({
    preferences,
    providers,
    leaveBuiltin: () => models.leaveBuiltin(),
    log,
  });
}
