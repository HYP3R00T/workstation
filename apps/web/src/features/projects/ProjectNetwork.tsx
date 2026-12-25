// What a project in a sandbox may reach on the network: everything, only the sites named here, or nothing.
import type { UpdateProject } from "@workstation/protocol";
import { useState } from "react";
import { SettingSelect, SettingsRow } from "@/components/settings/layout.tsx";
import { TextSetting } from "./project-fields.tsx";

export function ProjectNetwork({
  projectId,
  network,
  onChange,
}: {
  projectId: string;
  network: string[] | undefined;
  onChange: (change: UpdateProject) => void;
}) {
  // Chosen, with no site named yet.
  const [naming, setNaming] = useState(false);
  const value =
    network === undefined
      ? "on"
      : network.length > 0 || naming
        ? "sites"
        : "off";
  return (
    <>
      <SettingsRow
        label="Network"
        info="Commands, the agents' browser and the web tools are held to it. With named sites, Workstation sees which site a program asks for, not what it sends there: a site that takes uploads can take anything. The models themselves and MCP servers on named sites still get what they are sent."
      >
        <SettingSelect
          label="Network"
          value={value}
          items={[
            { value: "on", label: "On" },
            { value: "sites", label: "Named sites" },
            { value: "off", label: "Off" },
          ]}
          onChange={(next) => {
            setNaming(next === "sites");
            onChange({ network: next === "on" ? null : [] });
          }}
        />
      </SettingsRow>
      {value === "sites" ? (
        <TextSetting
          place={`project.sites:${projectId}`}
          label="Sites"
          info="One on each line, such as github.com. *.github.com is every site below it."
          value={(network ?? []).join("\n")}
          multiline
          onSave={(text) =>
            onChange({
              network: text.split(/[\s,]+/).filter((site) => site !== ""),
            })
          }
        />
      ) : null}
    </>
  );
}
