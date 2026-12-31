// What each page of Preferences asks Core for when it opens, to have it before the click (lib/read-ahead.ts). One that
// is missing here only shows a moment later. Left out: what starts a program or asks another computer, as looking for
// Claude Code or an update does, and Tailscale.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { readAhead } from "@/lib/kept-answers.ts";

const READS: Partial<Record<PreferenceTab, readonly string[]>> = {
  about: ["/api/about"],
  providers: [
    "/api/background-model",
    "/api/learning",
    "/api/extra-models/image",
    "/api/extra-models/decision",
  ],
  coordinator: ["/api/workspace-folders", "/api/workspace", "/api/tools"],
  conversations: [
    "/api/search/meaning",
    "/api/agent-defs",
    "/api/saved-prompts",
  ],
  plugins: ["/api/plugins"],
  agentdefs: ["/api/agent-defs", "/api/schedules"],
  skills: ["/api/skills"],
  tools: [
    "/api/tools",
    "/api/tools/rtk",
    "/api/machine/commands",
    "/api/computers",
  ],
  mcp: ["/api/services", "/api/tools"],
  hooks: ["/api/hooks", "/api/plugins"],
  system: ["/api/about", "/api/login-start", "/api/backups"],
  connect: ["/api/sessions"],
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
    `/api/plugins?project=${id}`,
  ]);
