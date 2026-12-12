// The skills found for the open conversation's project, for `$` in the message box and for marking `$skill` in
// messages. Core puts a mentioned skill's instructions into the message the model gets.
import type { SkillCatalog } from "@workstation/protocol";
import { useEffect, useState } from "react";
import type { SkillRef } from "@/features/chat/mentions.tsx";

export function useSkills(
  enabled: boolean,
  projectId: string | undefined,
): readonly SkillRef[] {
  const [skills, setSkills] = useState<readonly SkillRef[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void fetch(
      projectId === undefined
        ? "/api/skills"
        : `/api/skills?project=${projectId}`,
    )
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SkillCatalog | undefined) => {
        if (!current || body === undefined) return;
        setSkills(
          body.skills
            .filter((skill) => skill.status === "ok")
            .map(({ name, description, group }) => ({
              name,
              description,
              group,
            })),
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [enabled, projectId]);
  return skills;
}
