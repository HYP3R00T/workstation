// The conversation's mode, beside the model in the message box: Plan (look and plan, change nothing, ask to approve),
// Ask to edit (ask before each change) or Execute (work on its own). Shift+Tab in the message box moves to the next.
// Mode is a colour you can feel: blue for looking, amber for asking, green for acting.
import type { ConversationMode } from "@workstation/protocol";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import {
  type LucideIcon,
  MapIcon,
  PencilLineIcon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { workspaceApi } from "@/features/conversations/workspace.ts";

export const MODES: readonly {
  id: ConversationMode;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Its chip's colours: how much freedom the agent has. */
  tone: string;
}[] = [
  {
    id: "plan",
    label: "Plan",
    hint: "Looks and plans, changes nothing, then asks you to approve",
    icon: MapIcon,
    tone: "bg-info/12 text-info hover:bg-info/20",
  },
  {
    id: "ask",
    label: "Ask to edit",
    hint: "Asks before each change",
    icon: PencilLineIcon,
    tone: "bg-warning/12 text-warning hover:bg-warning/20",
  },
  {
    id: "execute",
    label: "Execute",
    hint: "Works on its own, asking only what is yours to decide",
    icon: ZapIcon,
    tone: "bg-success/12 text-success hover:bg-success/20",
  },
];

/** The event the message box sends on Shift+Tab; the mode control inside the same form moves to the next mode. */
export const CYCLE_MODE = "workstation:cycle-mode";

export function nextMode(mode: ConversationMode): ConversationMode {
  const at = MODES.findIndex((item) => item.id === mode);
  return MODES[(at + 1) % MODES.length]?.id ?? "execute";
}

export function ModeControl({
  conversation,
  mode = "execute",
}: {
  conversation: number;
  mode: ConversationMode | undefined;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const current = MODES.find((item) => item.id === mode) ?? MODES[2];
  const set = (next: ConversationMode) =>
    void workspaceApi.updateConversation(conversation, { mode: next });
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (form === null || form === undefined) return;
    const cycle = () =>
      void workspaceApi.updateConversation(conversation, {
        mode: nextMode(modeRef.current),
      });
    form.addEventListener(CYCLE_MODE, cycle);
    return () => form.removeEventListener(CYCLE_MODE, cycle);
  }, [conversation]);
  if (current === undefined) return null;
  const Icon = current.icon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Hint
            label={`${current.label}: ${current.hint} (Shift+Tab for the next mode)`}
            render={
              <Button
                ref={ref}
                variant="ghost"
                size="sm"
                aria-label={`Mode: ${current.label}`}
                className={cn(
                  "h-7 gap-1.5 rounded-full px-2.5 font-medium",
                  current.tone,
                )}
              />
            }
          />
        }
      >
        <Icon className="size-3.5" />
        <span>{current.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Mode</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(value) => set(value as ConversationMode)}
          >
            {MODES.map((item) => (
              <DropdownMenuRadioItem key={item.id} value={item.id}>
                <item.icon />
                <span className="flex min-w-0 flex-col">
                  <span>{item.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {item.hint}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
