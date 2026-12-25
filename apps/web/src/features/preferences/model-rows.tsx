// The rows that say which model does what, on Models & providers and, for what counts there too, beside Claude Code on
// About.
import type { BackgroundModel, ProviderState } from "@workstation/protocol";
import {
  BACKGROUND_OFF,
  settingDefinition,
} from "@workstation/protocol/settings";
import { SettingSelect, SettingsRow } from "@workstation/ui";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { LESS_THAN_CLAUDE_CODE } from "@/features/models/thinking.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";

export function ModelRow({
  setting,
  label,
  none,
  info,
  state,
}: {
  setting: "models.defaultModel" | "models.helpers" | "models.summaries";
  label: string;
  none: string;
  info: string;
  state: ProviderState | undefined;
}) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting={setting}
      label={label}
      htmlFor={setting}
      info={info}
    >
      <ModelSelect
        id={setting}
        label={label}
        state={state}
        value={String(preferences.value(setting) ?? "")}
        none={none}
        onChange={(next) => void preferences.set(setting, next)}
      />
    </SettingsRow>
  );
}

export function DefaultThinking() {
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  const setting = settingDefinition("models.defaultThinking");
  if (setting?.type !== "enum") return null;
  const saved = String(preferences.value("models.defaultThinking"));
  const less = (level: string) =>
    onClaudeCode && LESS_THAN_CLAUDE_CODE.includes(level);
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="default-thinking"
      info="How hard a new conversation's model thinks before answering. A model that cannot go that high uses its highest."
    >
      <SettingSelect
        id="default-thinking"
        label="Default thinking"
        value={less(saved) ? "low" : saved}
        items={setting.options
          .filter(({ value }) => !less(value))
          .map((option) =>
            // Claude Code has one more above it, which is its Max.
            onClaudeCode && option.value === "xhigh"
              ? { ...option, label: "Extra high" }
              : option,
          )}
        onChange={(next) =>
          void preferences.set("models.defaultThinking", next)
        }
      />
    </SettingsRow>
  );
}

export function BackgroundModelRow({
  state,
}: {
  state: ProviderState | undefined;
}) {
  const preferences = usePreferences();
  const setting = settingDefinition("models.background");
  const picked = String(preferences.value("models.background") ?? "");
  const { value: found } = useFetched<BackgroundModel>(
    "/api/background-model",
    0,
    `${picked} ${state?.providers.map((item) => item.connected).join()} ${preferences.value("models.enabled")}`,
  );
  if (setting === undefined) return null;
  const using = found?.using;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="background-model"
      info={setting.description}
    >
      <ModelSelect
        id="background-model"
        label={setting.title}
        state={state}
        value={picked}
        none={
          picked !== "" || found === undefined
            ? "Automatic"
            : `Automatic (${using?.slice(using.indexOf("/") + 1) ?? "none yet"})`
        }
        off={BACKGROUND_OFF}
        onChange={(next) => void preferences.set("models.background", next)}
      />
    </SettingsRow>
  );
}
