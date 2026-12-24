// Preferences › General › Backup: one now, one every day, where they go, and putting one back.
import type { BackupState } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Button,
  ErrorLine,
  Hint,
  IconButton,
  Section,
  SettingsGroup,
  Spinner,
} from "@workstation/ui";
import { ArchiveIcon, HistoryIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { SettingRow } from "@/components/settings/SettingRow.tsx";
import { call, request } from "@/lib/api.ts";
import { sizeText } from "@/lib/size.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { FolderRow } from "./FolderRow.tsx";

/** How many are listed; older ones are in the folder. */
const SHOWN = 10;

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function BackupSection() {
  const { value, reload } = useFetched<BackupState>("/api/backups", 3000);
  const [problem, setProblem] = useState<string>();
  const [checking, setChecking] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const daily = settingDefinition("backup.daily");
  const last = value?.last;
  const make = async () => {
    setProblem(await call("POST", "/api/backups"));
    reload();
  };
  const restore = async (name: string, at: number) => {
    setProblem(undefined);
    setChecking(name);
    const checked = await request<{ files: number }>(
      "POST",
      "/api/backups/check",
      { name },
    );
    setChecking(undefined);
    if (!checked.ok) return setProblem(checked.problem);
    setConfirm({
      title: `Go back to ${when(at)}?`,
      description:
        "The backup is whole. Conversations, files in your Workstation folder, settings and secrets become as they were then. What you have now is kept beside that folder. Workstation restarts.",
      confirm: "Restore",
      run: async () => call("POST", "/api/backups/restore", { name }),
    });
  };
  return (
    <Section
      title="Backup"
      info="Your Workstation folder with every conversation, and secrets, still encrypted. Not sign-ins, nor your own repositories."
    >
      <SettingsGroup>
        <Fact
          title="Backups"
          action={
            <Button
              size="sm"
              variant="secondary"
              disabled={value?.running !== false}
              onClick={() => void make()}
            >
              {value?.running === true ? <Spinner /> : <ArchiveIcon />}
              Back up now
            </Button>
          }
        >
          {(problem ?? (last?.ok === false ? last.detail : undefined)) !==
          undefined ? (
            <ErrorLine>{problem ?? last?.detail}</ErrorLine>
          ) : last?.kind === "restore" ? (
            <span className="break-all">{last.detail}</span>
          ) : value?.backups[0] === undefined ? (
            "None yet."
          ) : (
            `Last one ${when(value.backups[0].at)}.`
          )}
        </Fact>
        {daily === undefined ? null : <SettingRow setting={daily} />}
        <FolderRow
          settingKey="backup.folder"
          placeholder={value?.folder ?? "~/.workstation/backups"}
        />
        {(value?.backups.length ?? 0) === 0 ? null : (
          <ul className="flex flex-col py-1">
            {value?.backups.slice(0, SHOWN).map((item) => (
              <li
                key={item.name}
                className="flex items-center gap-3 px-4 py-1 text-sm"
              >
                <Hint label={item.name} render={<span className="flex-1" />}>
                  {when(item.at)}
                  {item.daily ? (
                    <span className="text-muted-foreground"> · daily</span>
                  ) : null}
                </Hint>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {sizeText(item.size)}
                </span>
                <IconButton
                  label="Restore"
                  disabled={value.running || checking !== undefined}
                  onClick={() => void restore(item.name, item.at)}
                >
                  {checking === item.name ? <Spinner /> : <HistoryIcon />}
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </Section>
  );
}
