// Preferences › General › Start at login: shown only where this Core can have a login service.
import type { LoginStartState } from "@workstation/protocol";
import {
  ErrorLine,
  Section,
  SettingsGroup,
  SettingsRow,
  Switch,
} from "@workstation/ui";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

export function LoginStartSection() {
  const { value, reload } = useFetched<LoginStartState>("/api/login-start");
  const [problem, setProblem] = useState<string>();
  if (value?.available !== true) return null;
  return (
    <Section title="Starting">
      <SettingsGroup>
        <SettingsRow
          label="Start at login"
          htmlFor="login-start"
          info="Runs Workstation as a systemd user service from your next login. Serves the built app; do not also run mise run server."
          hint={
            problem === undefined ? undefined : <ErrorLine>{problem}</ErrorLine>
          }
        >
          <Switch
            id="login-start"
            checked={value.on}
            onCheckedChange={async (on) => {
              setProblem(await call("PUT", "/api/login-start", { on }));
              reload();
            }}
          />
        </SettingsRow>
      </SettingsGroup>
    </Section>
  );
}
