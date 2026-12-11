// Preferences' categories, shown in the secondary sidebar, in two groups as in Console: Client, kept in this
// browser only, and Machine, kept by the Core of the machine chosen at the top of a machine page. Each group folds
// away and remembers it. The button at the bottom leaves Preferences, beside the gear that opened it.

import type { CoordinatorProfile } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  ArrowLeftIcon,
  BotIcon,
  ChevronRightIcon,
  KeyboardIcon,
  MessageSquareTextIcon,
  MonitorSmartphoneIcon,
  PaletteIcon,
  SparklesIcon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Avatar } from "@/features/coordinator/Avatar.tsx";

export const TAB_ICONS: Record<PreferenceTab, typeof PaletteIcon> = {
  appearance: PaletteIcon,
  keyboard: KeyboardIcon,
  chat: MessageSquareTextIcon,
  coordinator: SparklesIcon,
  providers: BotIcon,
  account: MonitorSmartphoneIcon,
  advanced: WrenchIcon,
};

export const PLACE_TITLES = {
  client: { title: "Client", hint: "Kept in this browser only" },
  machine: { title: "Machine", hint: "Kept by the machine's Core" },
} as const;

const OPEN_KEY = "workstation.preferences.groups";

function storedGroups(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}

function Group({
  place,
  children,
}: {
  place: "client" | "machine";
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => storedGroups()[place] ?? true);
  const { title } = PLACE_TITLES[place];
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(
          OPEN_KEY,
          JSON.stringify({ ...storedGroups(), [place]: next }),
        );
      }}
      render={<section aria-label={`${title} preferences`} />}
    >
      <h3>
        <CollapsibleTrigger className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <ChevronRightIcon
            aria-hidden="true"
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          {title}
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <ul className="flex flex-col gap-0.5 pl-3">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function PreferencesNav({
  tab,
  onTab,
  onClose,
  coordinator,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  /** The coordinator's look, for its own category. */
  coordinator: CoordinatorProfile | undefined;
}) {
  const items = (place: "client" | "machine") =>
    PREFERENCE_TABS.filter((item) => item.place === place).map((item) => {
      const Icon = TAB_ICONS[item.id];
      return (
        <li key={item.id}>
          <Button
            variant="ghost"
            aria-current={tab === item.id ? "page" : undefined}
            onClick={() => onTab(item.id)}
            className="w-full justify-start gap-2 px-2 font-normal hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
          >
            {item.id === "coordinator" && coordinator !== undefined ? (
              <Avatar
                avatar={coordinator.avatar}
                color={coordinator.color}
                className="size-5"
              />
            ) : (
              <Icon
                className={
                  tab === item.id ? "text-primary" : "text-muted-foreground"
                }
              />
            )}
            {item.id === "coordinator"
              ? (coordinator?.name ?? item.title)
              : item.title}
          </Button>
        </li>
      );
    });
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Preferences" />
      <nav
        aria-label="Preference categories"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3"
      >
        <Group place="client">{items("client")}</Group>
        <Group place="machine">{items("machine")}</Group>
      </nav>
      <div className="shrink-0 p-1.5">
        <Button
          variant="outline"
          className="w-full justify-start"
          onClick={onClose}
        >
          <ArrowLeftIcon />
          Close Preferences
        </Button>
      </div>
    </div>
  );
}
