// What the columns of the models page share: the filters, the picker's list, and a run of changes.

import type {
  ExtraModelKind,
  LoginState,
  ModelInfo,
  ProviderInfo,
} from "@workstation/protocol";
import { GiftIcon, ImageIcon, type LucideIcon, ScaleIcon } from "lucide-react";
import { usePreferences } from "@/state/settings/preferences.tsx";

/** "Echo" or "OpenAI · gpt-5.6-sol", for the header. */
export const SELECTED_KEY = "workstation.providers.selected";

export const ONLY_KEY = "workstation.providers.only";

/** What the lists can be narrowed to. */
export type Only = "free" | ExtraModelKind;

export const ONLY: Record<
  Only,
  {
    icon: LucideIcon;
    label: string;
    count: (provider: ProviderInfo) => number;
    has: (model: ModelInfo) => boolean;
  }
> = {
  free: {
    icon: GiftIcon,
    label: "Free models",
    count: (provider) => provider.freeModels,
    has: (model) => model.free,
  },
  decision: {
    icon: ScaleIcon,
    label: "Decision models: answer typed questions with odds, for decide",
    count: (provider) => provider.decisionModels,
    has: (model) => model.kind === "decision",
  },
  image: {
    icon: ImageIcon,
    label: "Image models: draw pictures, for generate_image",
    count: (provider) => provider.imageModels,
    has: (model) => model.kind === "image",
  },
};

export const isOnly = (value: string | null): value is Only =>
  value !== null && value in ONLY;

export type Run = (
  method: string,
  path: string,
  body?: unknown,
) => Promise<boolean>;

export function splitRef(ref: string): { provider: string; modelId: string } {
  const slash = ref.indexOf("/");
  return { provider: ref.slice(0, slash), modelId: ref.slice(slash + 1) };
}

/** The picker's list, in order, and the way to change it. */
export function usePickerList(): [string[], (next: string[]) => void] {
  const preferences = usePreferences();
  const list =
    (preferences.value("models.enabled") as string[] | undefined) ?? [];
  return [list, (next) => void preferences.set("models.enabled", next)];
}

/** Which column a narrow page shows. */
export type View = "providers" | "models" | "picker";

/** "200K context", "1M context". */
export function contextLabel(tokens: number): string {
  return tokens >= 1_000_000
    ? `${Number((tokens / 1_000_000).toFixed(1))}M context`
    : `${Math.round(tokens / 1000)}K context`;
}

/** What a provider's connection means for the person, in a sentence. */
export function connectionText(provider: ProviderInfo): string {
  if (provider.builtin) {
    return "Built in, for trying things out.";
  }
  if (provider.address !== undefined)
    return provider.studio === undefined
      ? provider.address
      : `${provider.address}, from ${provider.studio}`;
  if (provider.connected === "oauth") return "Signed in with your account.";
  if (provider.connected === "api_key") return "Connected with your API key.";
  return "Not connected.";
}

export const STATUS_TEXT: Record<LoginState["status"], string> = {
  running: "Signing in",
  done: "Connected",
  failed: "Sign-in failed",
  cancelled: "Sign-in cancelled",
};
