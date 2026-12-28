// The list above the message box: commands, agents, skills or paths to pick from.

import { ChosenDot, cn } from "@workstation/ui";
import { SlashIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { AgentFace } from "@/components/faces/AgentFace.tsx";
import { TOKEN_ICONS } from "@/features/conversation/chat/mentions/token-icons.tsx";
import type { AgentRef } from "@/state/conversations/agents.ts";
/** One row of the list above the box. */
export type Option = {
  key: string;
  label: string;
  hint: string;
  /** Where it comes from, kept at the end of its row. */
  tag?: string;
  icon: "command" | "skill" | "file" | "folder" | "agent";
  /** The agent's own face, drawn instead of the icon. */
  face?: AgentRef;
  /** The current value in a command's list: ticked at the right. */
  checked?: boolean;
  /** What Tab types for it; without one, Tab chooses it. */
  complete?: string;
  choose: () => void;
};

const MENU_ICONS = {
  command: SlashIcon,
  skill: TOKEN_ICONS.skill,
  file: TOKEN_ICONS.file,
  folder: TOKEN_ICONS.folder,
  agent: TOKEN_ICONS.agent,
} as const;

export function SuggestionList({
  label,
  root,
  noFolder,
  options,
  selected,
  onHighlight,
  below = false,
}: {
  /** Opens under the box, where there is no room over it. */
  below?: boolean;
  label: string;
  /** The folder the paths are in, when paths are listed. */
  root: string | undefined;
  /** Paths were asked for in a conversation that has no folder. */
  noFolder: boolean;
  options: readonly Option[];
  selected: number;
  onHighlight: (index: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // Keep the highlighted row in view while the arrow keys walk a long list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the row or the list changes
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, options.length]);
  return (
    <div
      role="listbox"
      aria-label={label}
      className={cn(
        "absolute inset-x-0 flex max-h-[min(18rem,40svh)] flex-col overflow-hidden rounded-xl border bg-popover text-sm text-popover-foreground shadow-lg",
        below ? "top-full mt-2" : "bottom-full mb-2",
      )}
    >
      {root !== undefined ? (
        <p className="shrink-0 truncate px-3.5 pt-2 pb-1 text-xs text-muted-foreground">
          In {root}, paths relative to it
        </p>
      ) : null}
      {noFolder ? (
        <p className="px-3.5 py-2.5 text-muted-foreground">
          This conversation has no project folder, so there are no paths to
          mention.
        </p>
      ) : (
        <div
          ref={list}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
        >
          {options.map((option, index) => {
            const Icon = MENU_ICONS[option.icon];
            return (
              <button
                key={option.key}
                type="button"
                role="option"
                aria-selected={selected === index}
                onMouseEnter={() => onHighlight(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => option.choose()}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left aria-selected:bg-accent aria-selected:text-accent-foreground"
              >
                {option.face !== undefined ? (
                  <AgentFace agent={option.face} className="size-4" />
                ) : option.icon === "command" ? null : (
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span
                  className={cn(
                    "font-mono text-[13px]",
                    option.icon === "file" || option.icon === "folder"
                      ? "min-w-0 truncate"
                      : "shrink-0",
                  )}
                >
                  {option.label}
                </span>
                {option.hint === "" ? null : (
                  <span className="min-w-0 truncate text-muted-foreground">
                    {option.hint}
                  </span>
                )}
                {option.checked === true ? (
                  <ChosenDot label="Chosen" className="ml-auto" />
                ) : null}
                {option.tag === undefined || option.tag === "" ? null : (
                  <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground">
                    {option.tag}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
