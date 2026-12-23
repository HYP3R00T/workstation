// Which other computer a project's heavy work runs on. Not there while the owner has none.
import type { Computer, Project, UpdateProject } from "@workstation/protocol";
import { SettingSelect, SettingsRow } from "@/components/settings/layout.tsx";
import { useFetched } from "@/lib/use-fetched.ts";

const HERE = "here";

export function ProjectComputer({
  project,
  onChange,
}: {
  project: Project;
  onChange: (change: UpdateProject) => void;
}) {
  const { value = [] } = useFetched<Computer[]>("/api/computers");
  const usable = value.filter(
    (item) => item.on || item.id === project.computer,
  );
  if (usable.length === 0) return null;
  return (
    <SettingsRow
      label="Other computer"
      info="Agents here run heavy commands on it without asking, and send it the project's files. Nothing there is fenced."
    >
      <SettingSelect
        label="Other computer"
        value={usable.find((item) => item.id === project.computer)?.id ?? HERE}
        items={[
          { value: HERE, label: "None" },
          ...usable.map((item) => ({ value: item.id, label: item.name })),
        ]}
        onChange={(next) => onChange({ computer: next === HERE ? null : next })}
      />
    </SettingsRow>
  );
}
