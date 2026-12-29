// The model that learns from past work: the owner's pick, or the one Core takes by itself.
import type { Learning, ProviderState } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import { SettingsRow } from "@workstation/ui";
import { ModelSelect } from "@/features/agent/models/ModelSelect.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function LearningModel({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  const { value: learning } = useFetched<Learning>(
    "/api/learning",
    0,
    `${preferences.value("learning.model")} ${preferences.value("models.background")}`,
  );
  const setting = settingDefinition("learning.model");
  if (setting === undefined) return null;
  const picked = String(preferences.value("learning.model") ?? "");
  const using = learning?.using;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="learning-model"
      info={setting.description}
      hint={
        learning?.missing ??
        (picked === "" ? using?.slice(using.indexOf("/") + 1) : undefined)
      }
    >
      <ModelSelect
        id="learning-model"
        label={setting.title}
        state={state}
        value={picked}
        none="Automatic"
        onChange={(next) => void preferences.set("learning.model", next)}
      />
    </SettingsRow>
  );
}
