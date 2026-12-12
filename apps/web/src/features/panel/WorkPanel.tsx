// The panel beside the conversation, split into the main area: its subagents and tasks, the files it wrote, and an
// overview of its context. Hidden by default; the status bar and "Show or hide the panel" open it. The design note is
// docs/discovery/scopes-and-settings.md, section 6.
import type { Item, UsageSummary, Workspace } from "@workstation/protocol";
import { BotIcon, FileOutputIcon, GaugeIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { AgentsTab } from "./AgentsTab.tsx";
import { ContextTab } from "./ContextTab.tsx";
import { OutputsTab } from "./OutputsTab.tsx";

type Tab = "agents" | "outputs" | "context";
const TAB_KEY = "workstation.panel.tab";
const TAB_EVENT = "workstation:panel-tab";
const TABS = [
  { id: "agents", label: "Agents", Icon: BotIcon },
  { id: "outputs", label: "Outputs", Icon: FileOutputIcon },
  { id: "context", label: "Context", Icon: GaugeIcon },
] as const;

/** Switches the panel to `tab`; the caller opens the panel. */
export function showPanelTab(tab: Tab) {
  localStorage.setItem(TAB_KEY, tab);
  window.dispatchEvent(new CustomEvent(TAB_EVENT, { detail: tab }));
}

export function WorkPanel({
  conversationId,
  workspace,
  items,
  usage,
}: {
  conversationId: number | undefined;
  workspace: Workspace | undefined;
  items: readonly Item[];
  usage: UsageSummary | undefined;
}) {
  const shell = useShell();
  const [tab, setTab] = useState<Tab>(() => {
    const value = localStorage.getItem(TAB_KEY);
    return value === "outputs" || value === "context" ? value : "agents";
  });
  useEffect(() => {
    const listen = (event: Event) => setTab((event as CustomEvent<Tab>).detail);
    window.addEventListener(TAB_EVENT, listen);
    return () => window.removeEventListener(TAB_EVENT, listen);
  }, []);
  return (
    <section
      id="work-panel"
      aria-label="Panel"
      className="flex h-full min-h-0 flex-col"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 px-2">
        <Tabs
          value={tab}
          onValueChange={(next) => {
            setTab(next as Tab);
            localStorage.setItem(TAB_KEY, String(next));
          }}
        >
          <TabsList>
            {TABS.map(({ id, label, Icon }) => (
              <Tooltip key={id}>
                <TooltipTrigger
                  render={<TabsTrigger value={id} aria-label={label} />}
                >
                  <Icon />
                  {/* Only the open tab names itself; the others say it on hover. */}
                  {tab === id ? <span>{label}</span> : null}
                </TooltipTrigger>
                <TooltipContent side="bottom">{label}</TooltipContent>
              </Tooltip>
            ))}
          </TabsList>
        </Tabs>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the panel"
          className="ml-auto"
          onClick={() => shell.togglePanel(false)}
        >
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-3 pb-3">
          {conversationId === undefined ? (
            <p className="py-2 text-sm text-muted-foreground">
              No conversation open.
            </p>
          ) : tab === "agents" ? (
            <AgentsTab
              key={conversationId}
              conversationId={conversationId}
              workspace={workspace}
            />
          ) : tab === "outputs" ? (
            <OutputsTab conversationId={conversationId} items={items} />
          ) : (
            <ContextTab
              conversationId={conversationId}
              workspace={workspace}
              usage={usage}
            />
          )}
        </div>
      </ScrollArea>
    </section>
  );
}
