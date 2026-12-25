// Parts of the window that show themselves when asked for from anywhere: studios and a project's settings.

import { useEffect, useMemo, useRef } from "react";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { revealSetting, searchEntries } from "@/features/preferences/search.ts";
import { doAction } from "@/features/studios/actions.tsx";
import {
  onStudioShown,
  openStudio,
  refreshStudios,
  setStudioNavigator,
  setStudioView,
  useStudios,
} from "@/features/studios/runtime.ts";
import { runInTerminal } from "@/features/terminal/panel.ts";
import { request } from "@/lib/api.ts";
import { conversationPlace, offerMessage } from "@/state/message-drafts.ts";
import { useMode } from "@/state/mode.ts";
import { useProjectPage } from "@/state/project-page.ts";
import {
  closeProjectSettings,
  openProjectSettings,
  useProjectSettingsAsked,
  useProjectSettingsTarget,
} from "@/state/project-settings.ts";
import { useShell } from "@/state/shell.ts";
import { placeOf } from "@/state/workspace.ts";
import type { Conversation } from "./App.tsx";
import { focusChatInput } from "./commands.ts";

/** Loads the studios' screens once, opens a studio's screen in the main area, and offers what studios do as commands. */
export function StudiosHost({
  conversation,
  onShowChat,
  stays,
}: {
  conversation: Conversation;
  /** Opens the chat beside the studio. */
  onShowChat: () => void;
  /** Set to the studio an agent showed: the chat stays with that agent (StudioStage.tsx). */
  stays: { current: string | undefined };
}) {
  const shell = useShell();
  const latest = useRef(conversation);
  latest.current = conversation;
  // Read the studios once: the shell changes on most renders, and reading again on each one made a loop (a new list
  // re-renders the app, which made a new shell).
  useEffect(() => void refreshStudios(), []);
  useEffect(() => {
    setStudioNavigator(
      () => {
        shell.closePreferences();
        shell.selectActivity("studios");
        stays.current = undefined;
      },
      (studio, id, draft) => {
        const { select, workspace } = latest.current;
        select(id);
        onShowChat();
        // Only its own conversations get its text: one just made may not be listed yet.
        const { conversation, project } = placeOf(workspace, id);
        if (
          draft === undefined ||
          (conversation !== undefined && project?.studio !== studio)
        )
          return;
        offerMessage(conversationPlace(id), draft);
        setTimeout(focusChatInput, 0);
      },
    );
    // An agent shows a screen: only where the person is with that agent or in that studio, and their chat stays.
    onStudioShown((view, conversationId) => {
      if (document.visibilityState !== "visible") return;
      const inStudio =
        document.querySelector(`[data-studio="${view.studio}"]`) !== null;
      if (!inStudio && latest.current.selected !== conversationId) return;
      setStudioView(view);
      if (inStudio) return;
      stays.current = view.studio;
      shell.closePreferences();
      shell.selectActivity("studios");
      onShowChat();
    });
  }, [shell, onShowChat, stays]);
  const { list, loaded } = useStudios();
  const commands = useMemo<Command[]>(
    () =>
      (list?.studios ?? [])
        .filter((studio) => studio.enabled)
        .flatMap((studio) => [
          ...(loaded[studio.id]?.added.screens ?? []).map(
            (screen, index): Command => ({
              id: `studio.${studio.id}.screen.${screen.id}`,
              title:
                index === 0
                  ? `Open ${studio.name}`
                  : `Open ${studio.name}: ${screen.title}`,
              category: "Studios",
              run: () =>
                openStudio({
                  studio: studio.id,
                  screen: screen.id,
                  params: {},
                }),
            }),
          ),
          ...(studio.actions ?? [])
            .filter((action) => action.palette)
            .map(
              ({ name, title }): Command => ({
                id: `studio.${studio.id}.action.${name}`,
                title,
                category: "Studios",
                keywords: studio.name,
                run: () => doAction(studio.id, name),
              }),
            ),
          ...(studio.commands ?? []).map(
            ({ id, title, keywords = "", screen, prompt = "" }): Command => ({
              id: `studio.${studio.id}.${id}`,
              title,
              category: "Studios",
              keywords: `${studio.name} ${keywords}`,
              run: async () => {
                if (screen !== undefined)
                  return openStudio({ studio: studio.id, screen, params: {} });
                const sectionId = latest.current.workspace?.sections.find(
                  (item) =>
                    studio.projectId !== undefined &&
                    item.projectId === studio.projectId,
                )?.id;
                const answer = await request<{ id: number }>(
                  "POST",
                  "/api/conversations",
                  {
                    ...(sectionId === undefined ? {} : { sectionId }),
                    message: { clientId: crypto.randomUUID(), text: prompt },
                  },
                );
                if (!answer.ok) throw new Error(answer.problem);
                latest.current.select(answer.value.id);
              },
            }),
          ),
        ]),
    [list, loaded],
  );
  useRegisterCommands(commands);
  return null;
}

/** Opens Preferences when a project's settings page is asked for, and a command for the current project's. */
export function ProjectSettingsHost({
  conversation,
}: {
  conversation: Conversation;
}) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const projectId = useProjectSettingsTarget();
  const asked = useProjectSettingsAsked();
  const inPreferences = shell.preferencesTab !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new ask for a project's settings opens Preferences
  useEffect(() => {
    if (projectId !== undefined && !inPreferences) shell.openPreferences();
  }, [asked]);
  // A project page newly opened in the main area takes the place of Preferences. This lives here, not in the side
  // list, which mounts afresh with each view and would close Preferences opened over a project page.
  const board = useProjectPage();
  useEffect(() => {
    if (board !== undefined) shellRef.current.closePreferences();
  }, [board]);
  // Leaving Preferences closes the project's page too.
  useEffect(() => {
    if (!inPreferences) closeProjectSettings();
  }, [inPreferences]);
  const current = placeOf(
    conversation.workspace,
    conversation.conversationId,
  ).project;
  const projects = conversation.workspace?.projects;
  const { mode } = useMode();
  const commands = useMemo<Command[]>(
    () => [
      // The project's saved commands, each run in a terminal of its own.
      ...(current?.commands ?? []).map(
        (item): Command => ({
          id: `project.run.${item.name}`,
          title: `Run ${item.name}`,
          category: "Terminal",
          keywords: item.command,
          run: () =>
            runInTerminal({
              command: item.command,
              title: item.name,
              cwd: current?.folders[0],
            }),
        }),
      ),
      ...(current === undefined
        ? []
        : [
            {
              id: "project.settings",
              title: `${current.name} settings`,
              category: "Project",
              slash: ["/project"],
              run: () => openProjectSettings(current.id),
            },
          ]),
      // Every setting and page by name, from the palette too.
      ...searchEntries(projects ?? [], mode).map(
        (entry): Command => ({
          id: `find.${entry.id}`,
          title: entry.title,
          category: entry.project === undefined ? "Preferences" : "Project",
          keywords: `${entry.where} ${entry.words}`,
          run: () => {
            if (entry.project !== undefined)
              return openProjectSettings(entry.project);
            shellRef.current?.openPreferences(entry.tab);
            if (entry.setting !== undefined) revealSetting(entry.setting);
          },
        }),
      ),
    ],
    [current, projects, mode],
  );
  useRegisterCommands(commands);
  return null;
}
