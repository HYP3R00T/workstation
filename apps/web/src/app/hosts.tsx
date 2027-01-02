// Parts of the window that show themselves when asked for from anywhere: studios and a project's settings.

import type { Workspace } from "@workstation/protocol";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Conversation } from "@/app/tab/talk.ts";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";
import { doAction } from "@/features/apps/studios/actions.tsx";
import {
  onStudioShown,
  openStudio,
  refreshStudios,
  setStudioNavigator,
  setStudioView,
  studioInView,
  useStudios,
} from "@/features/apps/studios/runtime.ts";
import { runInTerminal } from "@/features/apps/terminal/terminals.ts";
import { searchEntries } from "@/features/settings/preferences/search.ts";
import { request } from "@/lib/api.ts";
import {
  conversationPlace,
  offerMessage,
} from "@/state/drafts/message-drafts.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { revealSetting } from "@/state/settings/reveal.ts";
import { focusChatInput } from "@/state/window/chat-input.ts";
import {
  closeProjectSettings,
  openProjectSettings,
  useProjectSettingsAsked,
  useProjectSettingsTarget,
} from "@/state/window/project-settings.ts";
import { useShell } from "@/state/window/shell.ts";
import {
  onScreen,
  showStudio,
  spaceIn,
  spaceKey,
} from "@/state/window/tab-moves.ts";
import {
  changeSpace,
  openConversation,
  openHere,
  openStudioIn,
  tabsNow,
  useSpace,
} from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import { placeOf } from "@/state/workspace/workspace.ts";

/** Loads the studios' screens once, opens a studio beside its project's chat, and offers what studios do as commands. */
export function StudiosHost({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const latest = useRef(workspace);
  latest.current = workspace;
  useEffect(() => void refreshStudios(), []);
  useEffect(() => {
    setStudioNavigator(
      (view) => openStudioIn(view.studio),
      (studio, id, draft) => {
        openHere(id);
        // Only its own conversations get its text: one just made may not be listed yet.
        const { conversation, project } = placeOf(latest.current, id);
        if (
          draft === undefined ||
          (conversation !== undefined && project?.studio !== studio)
        )
          return;
        offerMessage(conversationPlace(id), draft);
        usedSide.set("left");
        setTimeout(focusChatInput, 0);
      },
    );
    // An agent shows a screen: only where the person is with that agent or in that studio, and their chat stays.
    onStudioShown((view, conversationId) => {
      if (document.visibilityState !== "visible") return;
      const key = spaceKey(tabsNow());
      if (key === undefined) return;
      const space = spaceIn(tabsNow(), key);
      const inStudio = space.studio === view.studio;
      if (!inStudio && !onScreen(space, false).includes(conversationId)) return;
      setStudioView(view);
      if (!inStudio) openStudioIn(view.studio, { key });
    });
  }, []);
  const { list, loaded } = useStudios();
  // The studio of the tab in view is the one on screen. One that was switched off or removed leaves it.
  const place = useSpace();
  const studio = place?.space.studio;
  const key = place?.key;
  useLayoutEffect(() => studioInView(studio), [studio]);
  const gone =
    list !== undefined &&
    studio !== undefined &&
    !list.studios.some((item) => item.id === studio && item.enabled);
  useEffect(() => {
    if (gone && key !== undefined)
      changeSpace(key, (space) => showStudio(space, undefined));
  }, [gone, key]);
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
                const sectionId = latest.current?.sections.find(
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
                openConversation(answer.value.id);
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
  // Leaving Preferences closes the project's page too.
  useEffect(() => {
    if (!inPreferences) closeProjectSettings();
  }, [inPreferences]);
  const key = useSpace()?.key;
  const current = conversation.workspace?.projects.find(
    (item) => item.id === key,
  );
  const projects = conversation.workspace?.projects;
  const claudeHere = useClaudeHere();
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
      ...searchEntries(projects ?? [], claudeHere).map(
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
    [current, projects, claudeHere],
  );
  useRegisterCommands(commands);
  return null;
}
