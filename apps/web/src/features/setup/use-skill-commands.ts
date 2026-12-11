// `/skill:name` in the message box: one command per skill found for the open conversation's project. Run alone, it
// sends `/skill:name`; with words after it, the message is sent as typed. Either way Core puts the skill's
// instructions into what the model gets.
import type { SkillCatalog } from "@workstation/protocol";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRegisterCommands } from "@/commands/CommandProvider.tsx";
import type { Command } from "@/commands/registry.ts";

export function useSkillCommands(
  send: ((text: string) => void) | undefined,
  projectId: string | undefined,
): void {
  const [names, setNames] = useState<string[]>([]);
  const sendRef = useRef(send);
  sendRef.current = send;
  const enabled = send !== undefined;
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
        setNames(
          body.skills
            .filter((skill) => skill.status === "ok")
            .map((skill) => skill.name),
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [enabled, projectId]);
  const commands = useMemo<Command[]>(
    () =>
      !enabled
        ? []
        : names.map((name) => ({
            id: `skill.${name}`,
            title: `Use the skill ${name}`,
            category: "Skills",
            palette: false,
            slash: [`/skill:${name}`],
            run: () => sendRef.current?.(`/skill:${name}`),
          })),
    [names, enabled],
  );
  useRegisterCommands(commands);
}
