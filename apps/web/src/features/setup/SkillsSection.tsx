// The Skills section of the setup sidebar: the skills found for this conversation's folder, each a name and a switch;
// the description and what its line costs are on hover. Shadowed and broken skills are left to the Skills page.
import type { SetSkills, SkillState } from "@workstation/protocol";
import { cn } from "cn";
import { RotateCcwIcon } from "lucide-react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { compact } from "./ContextSection.tsx";
import { SetupSection } from "./SetupSection.tsx";

export function SkillsSection({
  skills,
  title = "Skills",
  onChange,
}: {
  skills: readonly SkillState[];
  title?: string;
  onChange: (skills: SetSkills["skills"]) => void;
}) {
  const usable = skills.filter((skill) => skill.status === "ok");
  const on = usable.filter(
    (skill) => skill.enabled && skill.modelInvocable,
  ).length;
  const own = usable
    .filter((skill) => skill.source === "conversation")
    .map((skill) => skill.name);
  return (
    <SetupSection
      defaultOpen={false}
      id="skills"
      title={title}
      summary={usable.length === 0 ? "None" : `${on} of ${usable.length} on`}
      preferences="skills"
      actions={
        own.length === 0 ? null : (
          <ControlButton
            label="Use the project's skills"
            side="left"
            onClick={() =>
              onChange(Object.fromEntries(own.map((name) => [name, null])))
            }
          >
            <RotateCcwIcon />
          </ControlButton>
        )
      }
    >
      {usable.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None found.</p>
      ) : (
        <ul className="flex flex-col">
          {usable.map((skill) => (
            <li
              key={skill.path}
              className={cn(
                "flex h-8 items-center gap-2 rounded-md px-1 hover:bg-muted/40",
                (skill.dropped === true || !skill.modelInvocable) &&
                  "text-muted-foreground",
              )}
              title={[
                skill.description,
                !skill.modelInvocable
                  ? `Only with /skill:${skill.name}`
                  : skill.dropped === true
                    ? "Left out: the list is over its budget"
                    : `~${compact.format(skill.listingTokens)} tokens listed`,
                skill.path,
              ].join("\n\n")}
            >
              <span className="min-w-0 flex-1 truncate">{skill.name}</span>
              <Switch
                size="sm"
                aria-label={skill.name}
                disabled={!skill.modelInvocable}
                checked={skill.enabled && skill.modelInvocable}
                onCheckedChange={(checked) =>
                  onChange({ [skill.name]: checked })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </SetupSection>
  );
}
