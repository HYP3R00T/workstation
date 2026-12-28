import type { SkillInfo } from "@workstation/protocol";

/** A found skill, with the folder it lives in. */
export type FoundSkill = SkillInfo & {
  dir: string;
  /** Its text has commands Claude Code would run by itself, outside the fence (models/claude-code/own-things/own-skills.ts). */
  startsPrograms?: boolean;
};
