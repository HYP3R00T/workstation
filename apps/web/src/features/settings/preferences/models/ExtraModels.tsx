// Preferences › Models & providers: the models that draw pictures and make decisions.
import type {
  BackgroundModel,
  ExtraModelKind,
  ExtraModels,
} from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

/** Which model draws pictures and which makes decisions: neither chats, so they are not in the model picker. */
export function ExtraModelsSection() {
  return (
    <Section
      title="Image and decision models"
      info="What generate_image and decide use. They come with some accounts, such as OpenRouter and Radius, and are paid per use."
    >
      <SettingsGroup>
        <ExtraModelRow kind="image" settingKey="tools.imageModel" />
        <ExtraModelRow kind="decision" settingKey="tools.decisionModel" />
      </SettingsGroup>
    </Section>
  );
}

/** On Claude Code pictures still come from an account connected for pi. Without one there is nothing to choose. */
export function ImageModelSection() {
  const preferences = usePreferences();
  const { value: found } = useFetched<ExtraModels>("/api/extra-models/image");
  const picked = String(preferences.value("tools.imageModel") ?? "");
  if (found === undefined || (found.models.length === 0 && picked === ""))
    return null;
  return (
    <Section
      title="Image model"
      info="What generate_image uses: Claude Code draws no pictures itself. It comes with an account you connected for pi and is paid per use."
    >
      <SettingsGroup>
        <ExtraModelRow kind="image" settingKey="tools.imageModel" />
      </SettingsGroup>
    </Section>
  );
}

const AUTOMATIC = "__automatic__";

function ExtraModelRow({
  kind,
  settingKey,
}: {
  kind: ExtraModelKind;
  settingKey: "tools.imageModel" | "tools.decisionModel";
}) {
  const preferences = usePreferences();
  const { value: found } = useFetched<ExtraModels>(`/api/extra-models/${kind}`);
  const { value: background } = useFetched<BackgroundModel>(
    kind === "decision" ? "/api/background-model" : undefined,
  );
  const setting = settingDefinition(settingKey);
  if (found === undefined || setting === undefined) return null;
  const picked = String(preferences.value(settingKey) ?? "");
  // With no account that has such a model there is nothing to choose: say what is needed instead.
  if (found.models.length === 0 && picked === "")
    return (
      <Fact title={setting.title}>
        {background?.using === undefined
          ? `${found.missing}.`
          : `The background model (${background.using.slice(background.using.indexOf("/") + 1)}), as no account has a decision model.`}
      </Fact>
    );
  const items = [
    {
      value: AUTOMATIC,
      label:
        picked === "" && found.using !== undefined
          ? `Automatic (${found.using.slice(found.using.indexOf("/") + 1)})`
          : "Automatic",
    },
    ...found.models.map((model) => ({
      value: `${model.provider}/${model.id}`,
      label: `${model.name} · ${model.provider}`,
    })),
  ];
  if (picked !== "" && !items.some((item) => item.value === picked))
    items.push({ value: picked, label: `${picked} (not available)` });
  return (
    <SettingsRow
      data-setting={settingKey}
      label={setting.title}
      info={setting.description}
    >
      <SettingSelect
        label={setting.title}
        value={picked === "" ? AUTOMATIC : picked}
        items={items}
        onChange={(next) =>
          void preferences.set(settingKey, next === AUTOMATIC ? null : next)
        }
      />
    </SettingsRow>
  );
}
