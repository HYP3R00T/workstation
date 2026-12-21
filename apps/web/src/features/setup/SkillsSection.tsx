// The Skills section of the setup sidebar: the skills found for this conversation's folder, each a name and a switch;
// the description and what its line costs are on hover. Shadowed and broken skills are left to the Skills page.
import type { SetSkills, SkillState } from "@workstation/protocol";
import { ListRow, SwitchGroup } from "@workstation/ui";
import { groupSkills, switchable, tally } from "@/features/skills/groups.ts";
import { compact } from "./ContextBreakdown.tsx";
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
  return (
    <SetupSection
      defaultOpen={false}
      id="skills"
      title={title}
      summary={usable.length === 0 ? "—" : `${on}/${usable.length}`}
    >
      {usable.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None found.</p>
      ) : (
        <div className="flex flex-col">
          {groupSkills(usable).map((group) => {
            const { on, of } = tally(group.skills);
            return (
              <SwitchGroup
                key={group.id}
                id={`skills:${group.id}`}
                title={group.title}
                on={on}
                of={of}
                label={`${group.title} skills`}
                switchLabel={`All ${group.title} skills`}
                onToggle={(value) =>
                  onChange(
                    Object.fromEntries(
                      group.skills
                        .filter(switchable)
                        .map((skill) => [skill.name, value]),
                    ),
                  )
                }
              >
                {group.skills.map((skill) => (
                  <ListRow
                    key={skill.path}
                    indent={1}
                    title={skill.name}
                    muted={skill.dropped === true || !skill.modelInvocable}
                    hint={[
                      skill.description,
                      !skill.modelInvocable
                        ? `Only with $${skill.name}`
                        : skill.dropped === true
                          ? "Left out: the list is over its budget"
                          : `~${compact.format(skill.listingTokens)} tokens listed`,
                      skill.path,
                    ].join("\n\n")}
                    switchProps={{
                      checked: skill.enabled && skill.modelInvocable,
                      disabled: !skill.modelInvocable,
                      label: skill.name,
                      onChange: (checked) =>
                        onChange({ [skill.name]: checked }),
                    }}
                  />
                ))}
              </SwitchGroup>
            );
          })}
        </div>
      )}
    </SetupSection>
  );
}
