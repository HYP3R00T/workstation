// Preferences › Tools › Conversations in other programs: which of those found on this computer agents may read.
import {
  OTHER_CONVERSATIONS,
  OTHER_PROGRAMS,
} from "@workstation/protocol/settings";
import { ListRow, Section } from "@workstation/ui";
import { ProviderLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function OtherProgramsSection() {
  const { value } = useFetched<{ programs: string[] }>(
    "/api/tools/other-programs",
  );
  const preferences = usePreferences();
  const kept = preferences.value(OTHER_CONVERSATIONS);
  const on: readonly unknown[] = Array.isArray(kept) ? kept : [];
  const there = OTHER_PROGRAMS.filter(({ id }) => value?.programs.includes(id));
  if (value === undefined) return null;
  return (
    <Section
      title="Conversations in other programs"
      info="Agents may read what you wrote there, and never change it. For the chats of the Claude app or ChatGPT, ask there for a copy of your data and unpack it into conversations/imports in your Workstation folder."
    >
      {there.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">None found.</p>
      ) : null}
      <div className="flex flex-col">
        {there.map(({ id, name }) => (
          <ListRow
            key={id}
            icon={
              <ProviderLogo
                provider={id === "chatgpt" ? "openai" : id}
                name={name}
              />
            }
            title={name}
            muted={!on.includes(id)}
            switchProps={{
              checked: on.includes(id),
              label: `Let agents read conversations in ${name}`,
              onChange: (checked: boolean) =>
                void preferences.set(
                  OTHER_CONVERSATIONS,
                  checked ? [...on, id] : on.filter((one) => one !== id),
                ),
            }}
          />
        ))}
      </div>
    </Section>
  );
}
