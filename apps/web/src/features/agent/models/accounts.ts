// The accounts that can answer with the model on show, for the model menu: those of its provider, whichever that is.

import type { ClaudeCodeStatus } from "@workstation/protocol";
import { baseProvider, claudeAccountName } from "@workstation/protocol";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { fullest, useSubscriptions } from "@/state/core/machine.ts";
import {
  byAccount,
  providerAccountName,
  useClaudePlans,
} from "@/state/core/plans.ts";
import { useClaudeAccount, useProgramOf } from "@/state/settings/programs.ts";
import { chooseModel, type Setting } from "./ThinkingPicker.tsx";

export type Account = {
  id: string;
  name: string;
  /** The provider its models are listed under. */
  provider: string;
  /** It answers now. */
  chosen: boolean;
  /** The share of its fullest window, in percent, where that is known. */
  used?: number | undefined;
  choose: () => void;
};

/** One that several conversations may be signed in with, as a list of them has it. */
type Listed = { id: string; name: string; signedIn: boolean };

/**
 * Which of a program's accounts answers: the one chosen for the conversation while somebody is signed in to it, or else
 * the one in use. Only what can be chosen is kept.
 */
export function choosable(
  listed: readonly Listed[],
  own: string | undefined,
  inUse: string,
): { accounts: Listed[]; chosen: string } {
  const chosen =
    listed.find(({ id, signedIn }) => id === own && signedIn)?.id ?? inUse;
  return {
    accounts: listed.filter(({ id, signedIn }) => signedIn || id === chosen),
    chosen,
  };
}

/** The accounts of the model's provider; none where there is only one, so nothing is there to choose. */
export function useAccounts(
  setting: Setting | undefined,
  conversation: number | undefined,
  open: boolean,
): Account[] {
  const subscriptions = useSubscriptions();
  const ofProgram = useProgramOf(setting?.model) !== undefined;
  const { account: inUse, setAccount } = useClaudeAccount();
  const { plans } = useClaudePlans(ofProgram);
  const { value: status } = useFetched<ClaudeCodeStatus>(
    ofProgram ? "/api/claude-code" : undefined,
    0,
    `${inUse} ${open} ${plans.length}`,
  );
  if (setting === undefined) return [];
  const { provider, modelId } = setting.model;
  let found: Account[];
  if (ofProgram) {
    const all = status?.accounts ?? [];
    const { accounts, chosen } = choosable(
      all.map(({ id, signedIn }) => ({
        ...{ id, signedIn },
        name: claudeAccountName(all, id),
      })),
      setting.account,
      inUse,
    );
    found = accounts.map(({ id, name }) => {
      const usage = plans.find((plan) => plan.id === id)?.usage;
      return {
        ...{ id, name, provider },
        chosen: id === chosen,
        used: usage && fullest(usage),
        choose: () =>
          conversation === undefined
            ? setAccount(id)
            : void call("PATCH", `/api/conversations/${conversation}`, {
                account: id,
              }),
      };
    });
  } else
    found = setting.providers
      .filter(
        ({ id, connected }) =>
          connected !== undefined &&
          baseProvider(id) === baseProvider(provider),
      )
      .sort((a, b) => byAccount(a.id, b.id))
      .map(({ id, name }) => {
        const usage = subscriptions.find((item) => item.provider === id);
        return {
          ...{ id, provider: id },
          name: providerAccountName({ id, name }),
          chosen: id === provider,
          used: usage && fullest(usage),
          choose: () =>
            void chooseModel({ provider: id, modelId }, conversation),
        };
      });
  return found.length > 1 ? found : [];
}
