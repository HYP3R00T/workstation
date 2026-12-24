// The settings a studio declares, drawn as Workstation's own are. A secret goes in and is never shown again.
import type { StudioInfo, StudioSettingInfo } from "@workstation/protocol";
import {
  IconButton,
  Input,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  Switch,
} from "@workstation/ui";
import { XIcon } from "lucide-react";

type Value = string | number | boolean | null;

export function StudioSettings({
  studio,
  onSet,
}: {
  studio: StudioInfo;
  onSet: (change: Record<string, Value>) => void;
}) {
  return (
    <SettingsGroup>
      {(studio.settings ?? []).map((setting) => (
        <SettingsRow
          key={setting.key}
          label={setting.label}
          htmlFor={`${studio.id}-${setting.key}`}
          info={setting.info}
        >
          <Control
            // A value that changed elsewhere, or a secret just given, starts the field afresh.
            key={String(setting.value)}
            id={`${studio.id}-${setting.key}`}
            setting={setting}
            onSet={(value) => onSet({ [setting.key]: value })}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

function Control({
  id,
  setting,
  onSet,
}: {
  id: string;
  setting: StudioSettingInfo;
  onSet: (value: Value) => void;
}) {
  const { label, type, value } = setting;
  if (type === "switch")
    return <Switch id={id} checked={value === true} onCheckedChange={onSet} />;
  if (type === "choice")
    return (
      <SettingSelect
        id={id}
        label={label}
        value={String(value)}
        items={setting.options ?? []}
        onChange={onSet}
      />
    );
  const secret = type === "secret";
  const given = secret && value === true;
  return (
    <div className="flex w-full items-center gap-1">
      <Input
        id={id}
        type={secret ? "password" : type === "number" ? "number" : "text"}
        autoComplete="off"
        defaultValue={secret || value === undefined ? "" : String(value)}
        placeholder={given ? "Saved" : ""}
        min={setting.min}
        max={setting.max}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        onBlur={(event) => {
          const { value: text, valueAsNumber } = event.target;
          if (secret) {
            if (text !== "") onSet(text);
          } else if (text !== String(value ?? ""))
            onSet(
              text === "" ? null : type === "number" ? valueAsNumber : text,
            );
        }}
      />
      {given ? (
        <IconButton
          danger
          label={`Forget ${label}`}
          onClick={() => onSet(null)}
        >
          <XIcon />
        </IconButton>
      ) : null}
    </div>
  );
}
