// The menu at the top of the chat beside a studio: it changes who the person talks to, the studio staying on screen.
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { RunStateIcon } from "@/features/conversations/RunStateMark.tsx";
import { runState, useUnreadSet } from "@/state/run-state.ts";
import { threadButton } from "@/state/threads-ahead.ts";
import { shownTalks, type Talks, talkName } from "./talks.ts";

export function TalkMenu({
  talks,
  selected,
  onSelect,
}: {
  talks: Talks;
  selected: number | undefined;
  onSelect: (id: number) => void;
}) {
  const [all, setAll] = useState(false);
  const unread = useUnreadSet();
  const { first, conversations } = talks;
  const shown = shownTalks(conversations, all, selected);
  const more = conversations.length - shown.length;
  const name = talkName(talks, selected);
  return (
    <DropdownMenu
      // Each opening starts with the short list.
      onOpenChange={(open) => open && setAll(false)}
    >
      <DropdownMenuTrigger
        aria-label={`Who you talk to: ${name ?? "nobody yet"}`}
        render={
          <Button
            variant="ghost"
            className="min-w-0 flex-1 justify-between bg-muted/40 px-2.5"
          />
        }
      >
        <span className="truncate">{name}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-w-[min(24rem,var(--available-width))]">
        <DropdownMenuRadioGroup
          aria-label="Who you talk to"
          value={selected}
          onValueChange={onSelect}
        >
          {first.map(({ id, name }) => (
            <DropdownMenuRadioItem
              key={id}
              value={id}
              closeOnClick
              {...threadButton(id)}
            >
              <span className="truncate">{name}</span>
            </DropdownMenuRadioItem>
          ))}
          {conversations.length === 0 ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Conversations</DropdownMenuLabel>
                {shown.map((item) => {
                  const state = runState(item, unread.has(item.id));
                  return (
                    <Hint
                      key={item.id}
                      label={item.title}
                      whenCut
                      side="right"
                      render={
                        <DropdownMenuRadioItem
                          value={item.id}
                          closeOnClick
                          {...threadButton(item.id)}
                        />
                      }
                    >
                      <span className="min-w-0 truncate">{item.title}</span>
                      {state.kind === "idle" ? null : (
                        <RunStateIcon state={state} />
                      )}
                    </Hint>
                  );
                })}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuRadioGroup>
        {more > 0 ? (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => setAll(true)}
            className="text-muted-foreground"
          >
            View more
            <span className="ml-auto text-xs tabular-nums">{more}</span>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
