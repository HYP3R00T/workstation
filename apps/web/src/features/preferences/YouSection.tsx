// Preferences › System › You: the owner's name.
import {
  ErrorLine,
  Input,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { useState } from "react";
import { useSavedText } from "@/state/drafts.ts";
import { workspaceApi } from "@/state/workspace.ts";

export function YouSection({
  nickname,
}: {
  /** What Home's greeting and agents call the owner. */
  nickname: string | undefined;
}) {
  const [nameProblem, setNameProblem] = useState<string>();
  const name = useSavedText("appearance.name", nickname ?? "", async (text) =>
    setNameProblem(await workspaceApi.setNickname(text.trim())),
  );
  return (
    <Section title="You">
      <SettingsGroup>
        <SettingsRow
          label="Your name"
          htmlFor="your-name"
          info="What Home greets and agents call you. Core keeps it, so it is the same in every browser."
          hint={
            nameProblem === undefined ? undefined : (
              <ErrorLine>{nameProblem}</ErrorLine>
            )
          }
        >
          <Input
            id="your-name"
            value={name.text}
            maxLength={60}
            placeholder="Your first name"
            onChange={(event) => name.setText(event.target.value)}
            onFocus={name.onFocus}
            onBlur={name.onBlur}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </SettingsRow>
      </SettingsGroup>
    </Section>
  );
}
