// What a project, a model, an account and all else that work is grouped by is called on the Activity page, with its icon. A
// model is always named with its provider: the same one may run at several.
import {
  accountParts,
  baseProvider,
  type ProviderState,
  type WorkAsker,
  type WorkGrouping,
  type WorkName,
  type Workspace,
} from "@workstation/protocol";
import { cn } from "@workstation/ui";
import {
  BotIcon,
  CalendarDaysIcon,
  CircleDashedIcon,
  ClockIcon,
  HistoryIcon,
  LayoutGridIcon,
  type LucideIcon,
  MessageCircleIcon,
  MonitorIcon,
  UserIcon,
  UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { ProviderLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { providerAccountName, useClaudePlans } from "@/state/core/plans.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { useNames } from "./use-work.ts";
import { ASKER, dayText } from "./words.ts";

export type Thing = {
  name: string;
  /** Dim beside it: a model's provider, an account's own name. */
  beside?: string | undefined;
  icon: (className: string) => ReactNode;
};

export type Named = {
  key: string;
  name?: string | undefined;
  earlier?: true;
  projects?: readonly WorkName[];
};

export type ThingOf = (kind: WorkGrouping, of: Named) => Thing;

/** Both in one, for a place with room for one text. */
export const fullName = ({ name, beside }: Thing): string =>
  beside === undefined ? name : `${name}, ${beside}`;

const lucide = (Icon: LucideIcon) => (className: string) => (
  <Icon
    aria-hidden
    className={cn("shrink-0 text-muted-foreground", className)}
  />
);

const ASKS: Record<WorkAsker, LucideIcon> = {
  you: UserIcon,
  athena: BotIcon,
  lead: UsersIcon,
  agent: BotIcon,
  schedule: ClockIcon,
  studio: LayoutGridIcon,
  workstation: MonitorIcon,
};

/** `models` are those whose names are needed, as "provider/model". */
export function useThings(
  workspace: Workspace | undefined,
  models: readonly string[],
  now: number,
): ThingOf {
  const modelName = useNames(models);
  const providers =
    useFetched<ProviderState>("/api/providers").value?.providers;
  const { plans } = useClaudePlans(useClaudeHere());

  const providerName = (id: string) =>
    providers?.find((one) => one.id === id)?.name ?? id;
  const logo = (provider: string) => (className: string) => (
    <ProviderLogo
      provider={provider}
      name={providerName(provider)}
      className={className}
    />
  );
  const project = ({ key, name }: Named): Thing => {
    const found = workspace?.projects.find((one) => one.id === key);
    return {
      name:
        key === "none"
          ? "No project"
          : (found?.name ?? name ?? "A deleted project"),
      icon:
        found === undefined
          ? lucide(key === "none" ? MessageCircleIcon : CircleDashedIcon)
          : (className) => (
              <ProjectIcon
                icon={found.icon}
                color={found.color}
                project={found.id}
                className={className}
              />
            ),
    };
  };
  const athena = (className: string) =>
    workspace === undefined ? null : (
      <Avatar
        avatar={workspace.profile.avatar}
        color={workspace.profile.color}
        className={className}
      />
    );
  const account = (key: string): Thing => {
    const { provider, account: id } = accountParts(key);
    const own = providers?.find((one) => one.id === id);
    const label =
      id === undefined
        ? "account not recorded"
        : provider === "claude-code"
          ? plans.length === 0
            ? undefined
            : (plans.find((plan) => plan.id === id)?.usage.name ??
              "an account since removed")
          : own === undefined
            ? // A further account of a provider, and not one that is gone as a whole.
              providers === undefined || id === provider
              ? undefined
              : "an account since removed"
            : own.connected === "api_key"
              ? "API key"
              : own.builtin || own.address !== undefined
                ? undefined
                : providerAccountName(own);
    return {
      name: providerName(provider),
      beside: label,
      icon: logo(provider),
    };
  };

  return (kind, of) => {
    const { key, name, projects = [] } = of;
    if (of.earlier || key === "earlier")
      return {
        name: "From before answers were kept",
        icon: lucide(HistoryIcon),
      };
    if (kind === "project") return project(of);
    if (kind === "conversation") {
      const [home] = projects;
      const its =
        home === undefined || home.key === "none" ? undefined : project(home);
      return {
        name: name ?? "A deleted conversation",
        beside: its?.name,
        icon:
          key === String(workspace?.coordinator)
            ? athena
            : (its?.icon ?? lucide(MessageCircleIcon)),
      };
    }
    if (kind === "day")
      return {
        name: dayText(Number(key), now),
        beside:
          projects.map((one) => project(one).name).join(", ") || undefined,
        icon: lucide(CalendarDaysIcon),
      };
    if (key === "")
      return { name: "Not known", icon: lucide(CircleDashedIcon) };
    if (kind === "by")
      return {
        name: ASKER[key as WorkAsker] ?? key,
        icon:
          key === "athena" ? athena : lucide(ASKS[key as WorkAsker] ?? BotIcon),
      };
    if (kind === "account") return account(key);
    const provider = baseProvider(key.split("/", 1)[0] ?? "");
    return {
      name: modelName(key),
      beside: providerName(provider),
      icon: logo(provider),
    };
  };
}

/** A thing in a row of text: its icon, its name and what is dim beside it. */
export const ThingName = ({ thing }: { thing: Thing }) => (
  <span className="min-w-0 truncate text-left">
    {thing.name}
    {thing.beside === undefined ? null : (
      <span className="ml-2 text-[13.5px] text-muted-foreground">
        {thing.beside}
      </span>
    )}
  </span>
);
