// What each page of Preferences asks Core for when it opens, to have it before the click (lib/ahead.ts). One that is
// missing here only shows a moment later. Left out: what starts a program or asks another computer, as looking for
// Claude Code or an update does.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { readAhead } from "@/lib/kept.ts";

const READS: Partial<Record<PreferenceTab, readonly string[]>> = {
  about: ["/api/about", "/api/background-model"],
  providers: ["/api/background-model"],
  coordinator: ["/api/workspace-folders", "/api/workspace", "/api/tools"],
  memory: ["/api/memory/topics", "/api/search/meaning", "/api/learning"],
  agentdefs: ["/api/agent-defs"],
  instructions: ["/api/prompts", "/api/saved-prompts"],
  skills: ["/api/skills"],
  tools: [
    "/api/tools",
    "/api/tools/rtk",
    "/api/machine/commands",
    "/api/background-model",
    "/api/extra-models/image",
    "/api/extra-models/decision",
  ],
  mcp: ["/api/services", "/api/tools"],
  hooks: ["/api/hooks"],
  advanced: ["/api/login-start", "/api/backups", "/api/sessions"],
  computers: ["/api/computers"],
};

export const readPreferences = (tab: PreferenceTab): void =>
  readAhead(READS[tab] ?? []);

export const readProjectSettings = (id: string): void =>
  readAhead([
    "/api/tools",
    "/api/agent-defs",
    "/api/computers",
    `/api/agent-defs?project=${id}`,
    `/api/skills?project=${id}`,
    `/api/hooks?project=${id}`,
  ]);
