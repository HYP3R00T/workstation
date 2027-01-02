// What is used of every plan, for each account of each provider. Each account tells it with its answers; another Claude
// account is asked only where somebody looks at it, so nothing is asked in the background.
import {
  baseProvider,
  type ClaudeAccountsUsage,
  type SubscriptionUsage,
} from "@workstation/protocol";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { readSubscriptions, useSubscriptions } from "./machine.ts";

export const PLANS_PATH = "/api/claude-code/usage";

export type ClaudePlan = ClaudeAccountsUsage["accounts"][number];

/** Read whenever the subscriptions are, so all that shows them says the same. */
export function useClaudePlans(on: boolean) {
  const subscriptions = useSubscriptions();
  const { value } = useFetched<ClaudeAccountsUsage>(
    on ? PLANS_PATH : undefined,
    0,
    subscriptions,
  );
  return {
    plans: value?.accounts ?? [],
    reload: () => void readSubscriptions(),
  };
}

/** What was said of a plan this lately is not asked again. */
const FRESH = 5 * 60_000;
/** When each was asked last: one that cannot say is not asked at every look. */
const asked = new Map<string, number>();

/** Asks for what is used of the plans nobody spoke of lately, one after the other: each starts Claude Code. */
export async function checkPlans(plans: readonly ClaudePlan[]): Promise<void> {
  for (const { id, usage } of plans) {
    const last = Math.max(usage.checkedAt ?? 0, asked.get(id) ?? 0);
    if (Date.now() - last <= FRESH) continue;
    asked.set(id, Date.now());
    await request("POST", PLANS_PATH, { id });
    await readSubscriptions();
  }
}

/** A provider's own id first, then its further accounts as they were added. */
export const byAccount = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true });

/** What an account at a provider is called beside the others there; the first has only the provider's name. */
export const providerAccountName = ({
  id,
  name,
}: {
  id: string;
  name: string;
}): string => (baseProvider(id) === id ? "Account 1" : name);

export type ProviderPlans = {
  provider: string;
  name: string;
  accounts: { id: string; name: string; usage: SubscriptionUsage }[];
};

/** Every plan under its provider. */
export function plansByProvider(
  subscriptions: readonly SubscriptionUsage[],
  claude: readonly ClaudePlan[],
): ProviderPlans[] {
  const found = new Map<string, ProviderPlans>();
  const inOrder = [...subscriptions].sort((a, b) =>
    byAccount(a.provider, b.provider),
  );
  for (const item of inOrder) {
    const provider = baseProvider(item.provider);
    const group = found.get(provider) ?? {
      provider,
      name: item.name,
      accounts: [],
    };
    found.set(provider, group);
    group.accounts.push(
      // The one list has the account in use alone, the other has them all.
      ...(provider === "claude-code" && claude.length > 0
        ? claude.map(({ id, usage }) => ({ id, name: usage.name, usage }))
        : [
            {
              id: item.provider,
              name: providerAccountName({ id: item.provider, name: item.name }),
              usage: item,
            },
          ]),
    );
  }
  return [...found.values()];
}
