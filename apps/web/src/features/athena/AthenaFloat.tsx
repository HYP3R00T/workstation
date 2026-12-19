// Athena, floating: her conversation in a panel over whatever is on screen, opened from anywhere (the status bar, or
// its key) and closed with Esc. It says what she can see, so asking about "this" means the screen behind it.
import type { Workspace } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { MaximizeIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { type Shell, useShell } from "@/app/shell.tsx";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { toggleAthenaFloat, useAthenaFloat } from "./float.ts";

const OUTBOX = "workstation.outbox.athena";

export function AthenaFloat({
  workspace,
  sees,
  onOpenFull,
  composerControls,
}: {
  workspace: Workspace | undefined;
  /** What is on screen behind the panel, in a few words. */
  sees: (shell: Shell) => string;
  onOpenFull: () => void;
  composerControls: (
    conversation: ReturnType<typeof useConversation>,
  ) => ReactNode;
}) {
  const open = useAthenaFloat();
  const shell = useShell();
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") toggleAthenaFloat(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open || workspace === undefined) return null;
  return (
    <FloatPanel
      id={workspace.coordinator}
      workspace={workspace}
      sees={sees(shell)}
      onOpenFull={onOpenFull}
      composerControls={composerControls}
    />
  );
}

function FloatPanel({
  id,
  workspace,
  sees,
  onOpenFull,
  composerControls,
}: {
  id: number;
  workspace: Workspace;
  sees: string;
  onOpenFull: () => void;
  composerControls: (
    conversation: ReturnType<typeof useConversation>,
  ) => ReactNode;
}) {
  const conversation = useConversation(id, OUTBOX);
  const profile = workspace.profile;
  return (
    <section
      aria-label={`${profile.name}, floating`}
      className="fixed right-4 bottom-10 z-40 flex h-[min(620px,calc(100svh-6rem))] w-[min(440px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10"
    >
      <header className="flex h-12 shrink-0 items-center gap-2.5 px-3">
        <Avatar
          avatar={profile.avatar}
          color={profile.color}
          className="size-7"
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium">{profile.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {profile.name} sees: {sees}
          </p>
        </div>
        <Hint
          label="Open full size"
          render={
            <button
              type="button"
              aria-label={`Open ${profile.name} full size`}
              onClick={() => {
                toggleAthenaFloat(false);
                onOpenFull();
              }}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
            />
          }
        >
          <MaximizeIcon />
        </Hint>
        <Hint
          label="Close (Esc)"
          render={
            <button
              type="button"
              aria-label="Close (Esc)"
              onClick={() => toggleAthenaFloat(false)}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
            />
          }
        >
          <XIcon />
        </Hint>
      </header>
      <div className="min-h-0 flex-1">
        <Chat
          conversation={conversation}
          header={false}
          composerControls={composerControls(conversation)}
        />
      </div>
    </section>
  );
}
