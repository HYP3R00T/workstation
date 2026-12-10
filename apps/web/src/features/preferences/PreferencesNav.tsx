// Preferences' categories, shown in the secondary sidebar: first those of this client, which stay in this
// browser, then those of the selected machine, which its Core keeps.
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  BotIcon,
  BoxesIcon,
  DatabaseIcon,
  KeyboardIcon,
  MessageSquareTextIcon,
  MonitorSmartphoneIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  WrenchIcon,
} from "lucide-react";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";

export const TAB_ICONS: Record<PreferenceTab, typeof PaletteIcon> = {
  appearance: PaletteIcon,
  keyboard: KeyboardIcon,
  chat: MessageSquareTextIcon,
  general: SlidersHorizontalIcon,
  providers: BotIcon,
  account: MonitorSmartphoneIcon,
  studios: BoxesIcon,
  data: DatabaseIcon,
  advanced: WrenchIcon,
};

export function PreferencesNav({
  tab,
  onTab,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
}) {
  const group = (place: "client" | "machine", title: string, hint: string) => (
    <div className="flex flex-col gap-0.5">
      <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-sidebar-foreground/70">
        {title}
        <span className="block font-normal text-muted-foreground">{hint}</span>
      </h3>
      <ul className="flex flex-col gap-0.5">
        {PREFERENCE_TABS.filter((item) => item.place === place).map((item) => {
          const Icon = TAB_ICONS[item.id];
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => onTab(item.id)}
                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                {item.title}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Preferences" />
      <nav
        aria-label="Preference categories"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3"
      >
        {group("client", "This browser", "Kept in this browser only")}
        {group("machine", LOCAL_MACHINE.name, "Kept by this machine's Core")}
      </nav>
    </div>
  );
}
