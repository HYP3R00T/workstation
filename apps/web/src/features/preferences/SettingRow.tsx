// One setting, drawn from its declaration: a switch for on/off, a list for a choice. Reset returns it to its default.
import type {
  SettingDefinition,
  SettingKey,
} from "@workstation/protocol/settings";
import { RotateCcwIcon } from "lucide-react";
import { ControlButton } from "@/components/ControlButton.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { ScopeBadges } from "./ScopeBadges.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function SettingRow({ setting }: { setting: SettingDefinition }) {
  const preferences = usePreferences();
  const key = setting.key as SettingKey;
  const value = preferences.value(key);
  const id = `setting-${setting.key}`;
  return (
    <div
      data-setting={setting.key}
      className="-mx-2 flex items-start justify-between gap-6 px-2 py-3 transition-colors"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor={id} className="text-sm font-medium">
            {setting.title}
          </label>
          <ScopeBadges scopes={setting.scopes} applies={setting.applies} />
        </div>
        {setting.description === "" ? null : (
          <p
            className="truncate text-xs text-muted-foreground"
            title={setting.description}
          >
            {setting.description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {preferences.isSet(key) ? (
          <ControlButton
            label="Reset to default"
            onClick={() => void preferences.set(key, null)}
          >
            <RotateCcwIcon />
          </ControlButton>
        ) : null}
        {setting.type === "boolean" ? (
          <Switch
            id={id}
            checked={value === true}
            onCheckedChange={(checked) => void preferences.set(key, checked)}
          />
        ) : null}
        {setting.type === "enum" ? (
          <Select
            items={setting.options}
            value={String(value)}
            onValueChange={(next) => {
              if (next !== null) void preferences.set(key, next);
            }}
          >
            <SelectTrigger id={id} className="min-w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {setting.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
    </div>
  );
}
