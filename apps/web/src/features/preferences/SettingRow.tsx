// One setting, drawn from its declaration: a switch for on/off, a list for a choice. Reset returns it to its default.
import type {
  SettingDefinition,
  SettingKey,
} from "@workstation/protocol/settings";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function SettingRow({ setting }: { setting: SettingDefinition }) {
  const preferences = usePreferences();
  const key = setting.key as SettingKey;
  const value = preferences.value(key);
  const id = `setting-${setting.key}`;
  return (
    <div className="flex items-start justify-between gap-6 border-b py-4 last:border-b-0">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {setting.title}
        </label>
        <p className="text-xs text-muted-foreground">{setting.description}</p>
        <p className="mt-1 font-mono text-[11px] text-muted-foreground/70">
          {setting.key}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {preferences.isSet(key) ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void preferences.set(key, null)}
          >
            Reset
          </Button>
        ) : null}
        {setting.type === "boolean" ? (
          <Switch
            id={id}
            checked={value === true}
            onCheckedChange={(checked) => void preferences.set(key, checked)}
          />
        ) : null}
        {setting.type === "enum" ? (
          <select
            id={id}
            value={String(value)}
            onChange={(event) => void preferences.set(key, event.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-sm"
          >
            {setting.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
    </div>
  );
}
