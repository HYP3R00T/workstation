// The skills found for the open conversation's project, for `$` in the message box and for marking `$skill` in
// messages. Core puts a mentioned skill's instructions into the message the model gets.

import type { SkillCatalog, SkillGroup } from "@workstation/protocol";
import { useMemo } from "react";
import { useFetched } from "@/lib/use-fetched.ts";

export type SkillRef = {
  name: string;
  description: string;
  /** The group it belongs to, shown beside it in the `$` list. */
  group?: SkillGroup;
};

export function useSkills(
  enabled: boolean,
  projectId: string | undefined,
): readonly SkillRef[] {
  const catalog = useFetched<SkillCatalog>(
    !enabled
      ? undefined
      : projectId === undefined
        ? "/api/skills"
        : `/api/skills?project=${projectId}`,
  ).value;
  return useMemo(
    () => (catalog?.skills ?? []).filter((skill) => skill.status === "ok"),
    [catalog],
  );
}
