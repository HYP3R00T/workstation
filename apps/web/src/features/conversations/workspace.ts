// Reading the workspace (projects, sections, conversations) and changing it through Core.
import type {
  AskAnswer,
  ConversationInfo,
  CreateProject,
  Project,
  Section,
  UpdateCoordinator,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import { call } from "@/lib/api.ts";

const SELECTED_KEY = "workstation.conversation";

/** The conversation this browser last opened. */
export function storedSelection(): number | undefined {
  const value = Number(localStorage.getItem(SELECTED_KEY) ?? "");
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function storeSelection(id: number | undefined): void {
  if (id === undefined) localStorage.removeItem(SELECTED_KEY);
  else localStorage.setItem(SELECTED_KEY, String(id));
}

/** Where a conversation is filed. */
export function placeOf(
  workspace: Workspace | undefined,
  id: number | undefined,
): {
  conversation: ConversationInfo | undefined;
  section: Section | undefined;
  project: Project | undefined;
} {
  const conversation = workspace?.conversations.find((item) => item.id === id);
  const section = workspace?.sections.find(
    (item) => item.id === conversation?.sectionId,
  );
  const project = workspace?.projects.find(
    (item) => item.id === section?.projectId,
  );
  return { conversation, section, project };
}

/** Every call resolves to a problem to show, or undefined when it worked. */
export const workspaceApi = {
  createProject: (input: CreateProject) => call("POST", "/api/projects", input),
  updateProject: (id: string, patch: UpdateProject) =>
    call("PATCH", `/api/projects/${id}`, patch),
  /** The project's coordinator conversation (made the first time): its ID, or the problem to show. */
  openProjectCoordinator: async (
    projectId: string,
  ): Promise<{ id: number } | { problem: string }> => {
    const response = await fetch(`/api/projects/${projectId}/coordinator`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).catch(() => undefined);
    if (response === undefined)
      return { problem: "Core did not answer. Is it running?" };
    const body = (await response.json().catch(() => undefined)) as
      | { id?: number; error?: string }
      | undefined;
    if (response.ok && body?.id !== undefined) return { id: body.id };
    return { problem: body?.error ?? `Core answered ${response.status}.` };
  },
  clearProjectCoordinator: (projectId: string) =>
    call("POST", `/api/projects/${projectId}/coordinator/clear`, {}),
  clearCoordinator: () => call("POST", "/api/coordinator/clear"),
  updateCoordinator: (patch: UpdateCoordinator) =>
    call("PATCH", "/api/coordinator", patch),
  deleteProject: (id: string) => call("DELETE", `/api/projects/${id}`),
  createSection: (projectId: string, name: string) =>
    call("POST", `/api/projects/${projectId}/sections`, { name }),
  updateSection: (
    id: string,
    patch: { name?: string; instructions?: string },
  ) => call("PATCH", `/api/sections/${id}`, patch),
  deleteSection: (id: string) => call("DELETE", `/api/sections/${id}`),
  updateConversation: (
    id: number,
    patch: {
      title?: string;
      sectionId?: string | null;
      pinned?: boolean;
      archived?: boolean;
      /** Set the question it waits on aside for later, or bring it back. */
      parked?: boolean;
    },
  ) => call("PATCH", `/api/conversations/${id}`, patch),
  /** Sets one waiting question aside for later (true), or reopens it (false); nothing reaches the waiting work. */
  saveQuestion: (conversationId: number, callId: string, saved: boolean) =>
    call(
      "POST",
      `/api/conversations/${conversationId}/asks/${encodeURIComponent(callId)}/save`,
      { saved },
    ),
  /** Answers one question, from any view that shows it: the answer goes to the call that asked it, once. */
  answerQuestion: (conversationId: number, callId: string, answer: AskAnswer) =>
    call("POST", `/api/conversations/${conversationId}/answer`, {
      callId,
      answer,
    }),
  /** With `files`, its own folder under the Workstation folder goes too. */
  deleteConversation: (id: number, files = false) =>
    call("DELETE", `/api/conversations/${id}${files ? "?files=1" : ""}`),
  /** Its own turn limit (0: none) and automatic summaries; `null` follows Preferences again. */
  setRun: (
    id: number,
    run: { maxTurns?: number | null; autoCompaction?: boolean | null },
  ) => call("PUT", `/api/conversations/${id}/run`, run),
};

/** Makes a conversation in a section, or on its own; resolves to its ID, or a problem to show. */
export async function createConversation(
  sectionId: string | undefined,
): Promise<{ id: number } | { error: string }> {
  const response = await fetch("/api/conversations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(sectionId === undefined ? {} : { sectionId }),
  }).catch(() => undefined);
  if (response === undefined)
    return { error: "Core did not answer. Is it running?" };
  const body = (await response.json().catch(() => ({}))) as {
    id?: number;
    error?: string;
  };
  if (response.ok && body.id !== undefined) return { id: body.id };
  return { error: body.error ?? `Core answered ${response.status}.` };
}
