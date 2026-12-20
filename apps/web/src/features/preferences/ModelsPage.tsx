// Preferences › Models: what a new conversation starts with (Defaults), the small decision model that suggests where a
// message goes (Routing), which provider controls the model picker shows (In the model picker), the sign-ins and the
// picker's models (Providers), and how Core talks to providers (Requests).
import type { ProviderState, RoutingDecision } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  ComingSoonRow,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { ProviderLogo } from "@/features/models/ProviderLogo.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { DeclaredRows, Fact } from "./rows.tsx";
import { usePreferences } from "./use-preferences.tsx";

type Routing = {
  models: { provider: string; id: string; name: string; free: boolean }[];
  decisions: RoutingDecision[];
};

export function ModelsPage({ state }: { state: ProviderState | undefined }) {
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Defaults"
        line="What a new conversation starts with, instead of whatever you used last."
      >
        <SettingsGroup>
          <DefaultModel state={state} />
          <DefaultThinking />
          <BackgroundModel state={state} />
        </SettingsGroup>
      </Section>
      <Section
        title="Routing"
        line="Before a coordinator starts on your message, a small decision model suggests where it goes. Off: the coordinator reads everything and decides itself."
      >
        <SettingsGroup>
          <RoutingRows />
        </SettingsGroup>
      </Section>
      <Section
        title="In the model picker"
        line="Each provider shows only the controls it really has. They are picked in the conversation, not here."
      >
        <SettingsGroup>
          <PickerControls state={state} />
        </SettingsGroup>
      </Section>
      <Section
        title="Providers"
        line="Sign in with a subscription or add an API key, then choose which models show in your picker."
      >
        <div className="h-[38rem] min-h-0">
          <ModelsPanel state={state} />
        </div>
      </Section>
      <Section title="Requests" line="How Core talks to providers.">
        <SettingsGroup>
          <DeclaredRows keys={["agent.retries"]} />
          <ComingSoonRow
            label="Prompt cache length"
            hint="For API-key providers: keep the cache 5 minutes or 1 hour. Subscriptions decide this themselves."
            preview={
              <ToggleGroup
                variant="segmented"
                aria-label="Prompt cache length"
                value={["short"]}
              >
                {[
                  { value: "short", label: "Short" },
                  { value: "long", label: "Long" },
                  { value: "off", label: "Off" },
                ].map((option) => (
                  <ToggleGroupItem key={option.value} value={option.value}>
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            }
          />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function DefaultModel({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting="models.defaultModel"
      label="Model"
      htmlFor="default-model"
      hint="Only models in your picker, from providers you're signed in to. Empty: the one you used last."
    >
      <ModelSelect
        id="default-model"
        label="Default model"
        state={state}
        value={String(preferences.value("models.defaultModel") ?? "")}
        none="Same as last"
        onChange={(next) => void preferences.set("models.defaultModel", next)}
      />
    </SettingsRow>
  );
}

function DefaultThinking() {
  const preferences = usePreferences();
  const setting = settingDefinition("models.defaultThinking");
  if (setting?.type !== "enum") return null;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      hint="How hard a new conversation's model thinks before answering. A model that cannot go that high uses its highest."
      wide
    >
      <ToggleGroup
        variant="segmented"
        aria-label="Default thinking"
        value={[String(preferences.value("models.defaultThinking"))]}
        onValueChange={(values) => {
          const next = values[0];
          if (next !== undefined)
            void preferences.set("models.defaultThinking", next);
        }}
      >
        {setting.options.map((option) => (
          <ToggleGroupItem key={option.value} value={option.value}>
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingsRow>
  );
}

function BackgroundModel({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting="chat.titleModel"
      label="Background models"
      htmlFor="title-model"
      hint="A cheap model for conversation titles, asked once after the first message. None: a conversation is named after the start of its first message."
    >
      <ModelSelect
        id="title-model"
        label="Background model"
        state={state}
        value={String(preferences.value("chat.titleModel") ?? "")}
        none="First words, no model"
        onChange={(next) => void preferences.set("chat.titleModel", next)}
      />
    </SettingsRow>
  );
}

const OFF = "__off__";

/** The routing model, from the decision models Core knows, and the last decision it made. */
function RoutingRows() {
  const preferences = usePreferences();
  const routing = useFetched<Routing>("/api/routing").value;
  const value = String(preferences.value("routing.model") ?? "");
  const items = [
    { value: OFF, label: "Off" },
    ...(routing?.models ?? []).map((model) => ({
      value: `${model.provider}/${model.id}`,
      label: `${model.name} (${model.provider}${model.free ? ", free" : ""})`,
    })),
  ];
  if (value !== "" && !items.some((item) => item.value === value))
    items.push({ value, label: value });
  const last = routing?.decisions.at(-1);
  return (
    <>
      <SettingsRow
        data-setting="routing.model"
        label="Routing model"
        hint={
          routing !== undefined && routing.models.length === 0
            ? "No decision models are available from your providers yet."
            : "Each decision is saved, so Usage can show how often it was right."
        }
      >
        <SettingSelect
          label="Routing model"
          value={value === "" ? OFF : value}
          items={items}
          disabled={routing === undefined}
          onChange={(next) =>
            void preferences.set("routing.model", next === OFF ? null : next)
          }
        />
      </SettingsRow>
      <Fact title="What it decides">
        {last === undefined
          ? "Handle it here, hand it to one of your agents, or ask you first. The choices come from your agents' descriptions. No decisions yet."
          : `Last: ${choiceText(last.choice)} (${Math.round(last.confidence * 100)}% sure), by ${last.model}. The choices come from your agents' descriptions, plus handle it here and ask you first.`}
      </Fact>
    </>
  );
}

function choiceText(choice: string): string {
  if (choice === "here") return "handle it here";
  if (choice === "ask") return "ask you first";
  return choice.startsWith("agent:")
    ? `hand it to ${choice.slice("agent:".length)}`
    : choice;
}

/** The request APIs with controls, by the providers that use them. */
const CONTROLS: Record<string, string[]> = {
  openai: ["Thinking", "Fast"],
  "openai-codex": ["Thinking", "Fast", "Answer length"],
};

/** Each signed-in provider and the controls its models show in the picker. */
function PickerControls({ state }: { state: ProviderState | undefined }) {
  const connected = (state?.providers ?? []).filter(
    (provider) => provider.connected !== undefined && !provider.builtin,
  );
  if (connected.length === 0)
    return (
      <Fact title="No providers yet">
        Sign in below; each provider's controls show here.
      </Fact>
    );
  return connected.map((provider) => (
    <SettingsRow
      key={provider.id}
      label={provider.name}
      hint={
        CONTROLS[provider.id] === undefined
          ? "Thinking, where the model thinks. Nothing else to set for this sign-in."
          : provider.id === "openai-codex"
            ? "Fast uses more of your plan; Answer length sets how long answers are."
            : "Fast uses priority processing, billed higher."
      }
    >
      <span className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
        <ProviderLogo
          provider={provider.id}
          name={provider.name}
          className="size-3.5"
        />
        {(CONTROLS[provider.id] ?? ["Thinking"]).join(" · ")}
      </span>
    </SettingsRow>
  ));
}
