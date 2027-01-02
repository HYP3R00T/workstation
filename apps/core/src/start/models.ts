// Third step: everything that answers. Claude Code, the providers with what is signed in, which models are used for what,
// and what they cost. It comes before the conversations: a turn that was cut off may ask a model at once.
import { extraModels } from "../agent/builtins/kernel.ts";
import { Rtk } from "../agent/tools/rtk.ts";
import { inBackground } from "../base/shared/in-background.ts";
import type { CoreOptions } from "../core-types.ts";
import { PlanWatch } from "../models/claude-code/accounts/plan-watch.ts";
import { openClaudeCode } from "../models/claude-code/open.ts";
import { CLAUDE_MODELS } from "../models/claude-code/runs-on.ts";
import { smallModelChoices } from "../models/providers/background.ts";
import { createEchoProvider } from "../models/providers/echo.ts";
import { ExtraModelChoice } from "../models/providers/extra-models.ts";
import { ProviderHost } from "../models/providers/host.ts";
import { createStubProvider } from "../models/scripted/provider.ts";
import { openMeters } from "../models/usage/open.ts";
import type { Closing } from "./closing.ts";
import type { Stores } from "./stores.ts";

export type Models = Awaited<ReturnType<typeof openModels>>;

export async function openModels(
  options: CoreOptions,
  { home, preferences, activity, log }: Stores,
  closing: Closing,
) {
  const rtk = new Rtk(() => preferences.value("tools.shortOutput") !== false);
  inBackground(rtk.status(), log, "look for rtk");
  const claude = await openClaudeCode({
    folder: home.claudeCode,
    shared: home.staging,
    accounts: home.claudeAccounts,
    preferences,
    shorten: (command) => rtk.rewrite(command),
    env: options.claudeEnv,
    log,
  });
  const claudeEndsNow = closing.add("end Claude Code", () => claude.close());
  const providers = await ProviderHost.open({
    claude: {
      provider: claude.provider,
      installed: () => claude.program.installed(),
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
  closing.add("end the sign-ins to providers", () => providers.close());

  const picker = () => [
    ...(preferences.value("models.enabled") as readonly string[]),
    ...CLAUDE_MODELS,
  ];
  const planWatch = new PlanWatch({
    program: claude.program,
    preferences,
    activity,
    log,
  });
  const { subscriptions, spending } = await openMeters({
    home,
    providers,
    preferences,
    activity,
    claude: planWatch,
    log,
  });
  closing.add("save what the subscriptions used", () => subscriptions.close());
  closing.add("save what was spent", () => spending.close());
  planWatch.meters = subscriptions;

  const extras = new ExtraModelChoice(providers.models, (kind) =>
    String(
      preferences.value(
        kind === "image" ? "tools.imageModel" : "tools.decisionModel",
      ),
    ),
  );
  /** The model new conversations start with, once the conversations are open. */
  const usual = { model: () => providers.defaultModel };
  const { background, learner } = smallModelChoices(
    {
      models: providers.models,
      picker,
      isSubscription: (id) => providers.isSubscription(id),
      builtin: providers.defaultModel.provider,
      beside: () => usual.model(),
    },
    (key) => String(preferences.value(key) ?? ""),
  );
  /** Works out again which model does each small job. */
  const choose = () =>
    Promise.all([extras, background, learner].map((item) => item.refresh()));
  await choose();
  extraModels.choice = extras;
  extraModels.picker = picker;
  extraModels.background = () => background.chosen();

  const readCatalogs = () =>
    inBackground(
      providers.refreshCatalogs().then(choose),
      log,
      "list the accounts' models",
    );
  readCatalogs();
  providers.onCredential = (id) => {
    subscriptions.forget(id);
    readCatalogs();
  };
  return {
    rtk,
    claude,
    /** Has Claude Code end before all that opened until then. */
    claudeEndsNow,
    usual,
    providers,
    planWatch,
    subscriptions,
    spending,
    extras,
    background,
    learner,
    choose,
  };
}
