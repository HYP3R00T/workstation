// Preferences, models and provider sign-ins.

import {
  AddAccount,
  AddProvider,
  type ClaudeAccountsUsage,
  claudeAccountName,
  ExtraModelKind,
  LoginAnswer,
  ModelOptions,
  ModelRef,
  NameClaudeAccount,
  OneClaudeAccount,
  OwnModelChange,
  PreferencesPatch,
  StartLogin,
  ThinkingChoice,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { changed } from "../../conversation/host/recording.ts";
import { CLAUDE_CODE } from "../../models/claude-code/models.ts";
import { prunePicker } from "../../models/providers/picker.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import type { Api } from "../router.ts";

export function modelsRoutes({ on, options }: Api): void {
  const { providers, preferences } = options;
  on("GET", "/api/preferences", () => preferences.get());
  on("PATCH", "/api/preferences", async (c) => {
    const patch = await c.body(PreferencesPatch);
    const done = await preferences.patch(patch);
    for (const [key, value] of Object.entries(patch.set ?? {}))
      changed(
        options.conversation.env.record,
        key,
        value ?? "the usual",
        signedInAs(c.session),
      );
    return done;
  });
  on("GET", "/api/providers", () => providers.state());
  on("GET", "/api/claude-code", (c) =>
    options.claudeCode.status({ again: c.query("again") !== undefined }),
  );
  on("POST", "/api/claude-code/accounts", () => ({
    id: options.claudeCode.addAccount(),
  }));
  on("DELETE", "/api/claude-code/accounts", async (c) => {
    const { id } = await c.body(OneClaudeAccount);
    const next = await options.claudeCode.removeAccount(id);
    if (next !== undefined)
      await preferences.patch({
        revision: preferences.get().revision,
        set: { "claudeCode.account": next === "" ? null : next },
      });
    options.subscriptions.forgetAccount(
      CLAUDE_CODE,
      id,
      options.claudeCode.used,
    );
  });
  on("PUT", "/api/claude-code/account-name", async (c) => {
    const { id, name } = await c.body(NameClaudeAccount);
    options.claudeCode.nameAccount(id, name);
  });
  const plans = async (): Promise<ClaudeAccountsUsage> => {
    const { accounts } = await options.claudeCode.status();
    const { used } = options.claudeCode;
    return {
      accounts: accounts
        .filter(({ signedIn, plan }) => signedIn && plan !== undefined)
        .map(({ id }) => ({
          id,
          inUse: id === used,
          usage: {
            ...options.subscriptions.ofAccount(CLAUDE_CODE, id, used),
            name: claudeAccountName(accounts, id),
          },
        })),
    };
  };
  on("GET", "/api/claude-code/usage", plans);
  on("POST", "/api/claude-code/usage", async (c) => {
    const { id } = await c.body(OneClaudeAccount);
    const windows = await options.claudeCode.planUse(id);
    // Another one may have been chosen meanwhile, so which is in use is asked now.
    options.subscriptions.told(
      CLAUDE_CODE,
      id,
      options.claudeCode.used,
      windows,
    );
    return plans();
  });
  on("PUT", "/api/model", async (c) => {
    await providers.chooseModel(await c.body(ModelRef));
    return providers.state();
  });
  on("PUT", "/api/model-options", async (c) => {
    await providers.chooseOptions(await c.body(ModelOptions));
    return providers.state();
  });
  on("PUT", "/api/thinking", async (c) => {
    await providers.chooseThinking((await c.body(ThinkingChoice)).level);
    return providers.state();
  });
  on("GET", "/api/extra-models/:id", (_, kind) => {
    const known = ExtraModelKind.safeParse(kind);
    if (!known.success) throw new RequestError(404, "No such kind of model.");
    return options.extras.list(known.data);
  });
  on("GET", "/api/background-model", () => options.background.info());
  on("POST", "/api/providers", async (c) => ({
    id: await providers.addOwn(await c.body(AddProvider)),
  }));
  on("DELETE", "/api/providers/:id", async (_, id) => {
    await providers.removeOwn(id);
    await prunePicker(preferences, providers);
  });
  on("POST", "/api/providers/:id/accounts", async (c, id) => ({
    id: await providers.addAccount(id, (await c.body(AddAccount)).name),
  }));
  on("POST", "/api/providers/:id/refresh", async (_, id) => ({
    added: await providers.refreshModels(id),
  }));
  on("PUT", "/api/providers/:id/models", async (c, id) =>
    providers.setOwnModel(await c.body(OwnModelChange), id),
  );
  on("GET", "/api/providers/:id/models", async (_, id) => ({
    models: await providers.catalogOf(id),
  }));
  on("POST", "/api/providers/:id/login", async (c, id) =>
    providers.startLogin(id, (await c.body(StartLogin)).method),
  );
  on("DELETE", "/api/providers/:id/credential", async (_, id) => {
    await providers.disconnect(id);
    // The provider's models leave the model picker with it.
    await prunePicker(preferences, providers);
    return providers.state();
  });
  on("POST", "/api/logins/:id/answer", async (c, id) => {
    const { promptId, value } = await c.body(LoginAnswer);
    providers.logins.answer(id, promptId, value);
  });
  on("POST", "/api/logins/:id/cancel", (_, id) => {
    providers.logins.cancel(id);
  });
  on("DELETE", "/api/logins/:id", (_, id) => {
    providers.logins.dismiss(id);
  });
}
