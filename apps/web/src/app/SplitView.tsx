// A conversation with another beside it.

import type { Workspace } from "@workstation/protocol";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { placeOf } from "@/features/conversations/workspace.ts";
import { ModelControl } from "@/features/models/ModelControl.tsx";
import {
  type QuickPick,
  QuickPicks,
  quickPickItems,
} from "@/features/models/QuickPicks.tsx";
import { settingOf } from "@/features/models/ThinkingPicker.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { ContextMeter } from "@/features/setup/ContextMeter.tsx";
import { Pane } from "@/features/split/pane.tsx";
import { SidePane } from "@/features/split/SidePane.tsx";
import { openSide, sideNow, useSide } from "@/features/split/split.ts";
import type { Conversation } from "./App.tsx";
import { quickPickChoices } from "./commands.ts";
import { useShell } from "./shell-context.ts";

/** A new conversation's title: "New conversation", in its project when it has one. */
export function DraftTitle({ conversation }: { conversation: Conversation }) {
  const section = conversation.workspace?.sections.find(
    (item) => item.id === conversation.draftSection,
  );
  const project = conversation.workspace?.projects.find(
    (item) => item.id === section?.projectId,
  );
  return (
    <span className="flex items-center gap-2">
      {project === undefined ? null : (
        <>
          <ProjectIcon icon={project.icon} color={project.color} />
          <span className="text-muted-foreground">{project.name}</span>
          <span className="text-muted-foreground/60">/</span>
        </>
      )}
      New conversation
    </span>
  );
}

/** The model control for one conversation, or for the defaults of a new one when `id` is undefined. */
/** Where a new terminal starts: the open conversation's worker checkout or project folder, else home. */
export function terminalFolder(
  workspace: Workspace | undefined,
  id: number | undefined,
): string | undefined {
  const info = workspace?.conversations.find((item) => item.id === id);
  if (info?.checkout !== undefined) return info.checkout.path;
  return placeOf(workspace, id).project?.folders[0];
}

/**
 * The main conversation, with a second one beside it when one is open to the side (not on a narrow window). Each pane
 * is a whole conversation: its title bar, its close button, its message box and its toolbox.
 */
export function SplitView({
  conversation,
  toolbox,
  children,
}: {
  conversation: Conversation;
  /** The main conversation's toolbox, inside its pane while split. */
  toolbox: ReactNode;
  children: ReactNode;
}) {
  const shell = useShell();
  const side = useSide();
  const shown = conversation.selected;
  /** The conversation shown before this one, which Mod+\ opens beside it. */
  const before = useRef<number | undefined>(undefined);
  const current = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (shown === undefined || shown === current.current) return;
    before.current = current.current;
    current.current = shown;
  }, [shown]);
  const workspace = conversation.workspace;
  // A side conversation that was deleted closes its pane.
  useEffect(() => {
    if (
      workspace !== undefined &&
      side !== undefined &&
      !workspace.conversations.some((item) => item.id === side)
    )
      openSide(undefined);
  }, [workspace, side]);
  const [focused, setFocused] = useState<"main" | "side">("main");
  const select = conversation.select;
  const commands = useMemo<Command[]>(
    () => [
      {
        id: "view.toggleSidePane",
        keywords: "split pane two conversations side by side",
        title:
          "Open the previous conversation to the side, or close the side pane",
        category: "View",
        keys: [{ key: "Mod+\\" }],
        worksWhileTyping: true,
        run: () => {
          if (sideNow() !== undefined) openSide(undefined);
          else if (
            before.current !== undefined &&
            before.current !== current.current
          )
            openSide(before.current);
        },
      },
    ],
    [],
  );
  useRegisterCommands(commands);
  const closeMain = useCallback(() => {
    const other = sideNow();
    openSide(undefined);
    if (other !== undefined) select(other);
  }, [select]);
  if (side === undefined || side === shown || shell.narrow)
    return <div className="h-full min-h-0">{children}</div>;
  return (
    <ResizablePanelGroup orientation="horizontal" className="h-full min-h-0">
      <ResizablePanel id="main" minSize="360px">
        <Pane
          toolbox={toolbox}
          focused={focused === "main"}
          onFocus={() => setFocused("main")}
          onClose={closeMain}
        >
          {children}
        </Pane>
      </ResizablePanel>
      <ResizableHandle className="w-px bg-border/50" />
      <ResizablePanel id="side" minSize="360px">
        <SidePane
          key={side}
          id={side}
          focused={focused === "side"}
          onFocus={() => setFocused("side")}
          composerControls={(other) => (
            <ComposerControls conversation={other} id={side} />
          )}
        />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

export function ComposerControls({
  conversation,
  id,
}: {
  conversation: Pick<Conversation, "workspace" | "providers" | "live">;
  id: number | undefined;
}) {
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === id,
  );
  return (
    <>
      {info === undefined ? null : (
        <ContextMeter
          conversationId={info.id}
          busy={conversation.live.busy}
          usage={conversation.live.usage}
        />
      )}
      <ModelControl
        state={settingOf(conversation.providers, info)}
        conversation={info?.id}
      />
    </>
  );
}

export function ModelQuickPicks({
  pick,
  onClose,
  conversation,
}: {
  pick: QuickPick | undefined;
  onClose: () => void;
  conversation: Conversation;
}) {
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === conversation.conversationId,
  );
  const preferences = usePreferences();
  const state = settingOf(conversation.providers, info);
  quickPickChoices.current = (kind) =>
    quickPickItems(
      kind,
      state,
      (preferences.value("models.enabled") as string[]) ?? [],
      info?.id,
    );
  return (
    <QuickPicks
      open={pick}
      onClose={onClose}
      state={state}
      conversation={info?.id}
    />
  );
}
