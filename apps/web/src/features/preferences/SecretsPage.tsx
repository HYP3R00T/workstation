// Preferences, Secrets: values agents use by name without seeing them. A value goes in and never comes back out: the
// page shows names and dates, and lets the owner add, replace, rename and delete. Agents get them as environment
// variables in bash, and Core masks any value that shows up in a tool's result.
import type { SecretInfo } from "@workstation/protocol";
import {
  Button,
  EmptyState,
  Input,
  RowAction,
  SettingsGroup,
} from "@workstation/ui";
import {
  CheckIcon,
  KeyRoundIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api.ts";

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

function ago(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
}

export function SecretsPage() {
  const [secrets, setSecrets] = useState<SecretInfo[]>();
  const [problem, setProblem] = useState<string>();
  const load = useCallback(async () => {
    const response = await fetch("/api/secrets").catch(() => undefined);
    if (response?.ok !== true) {
      setProblem("Core did not answer with the secrets.");
      return;
    }
    setSecrets(((await response.json()) as { secrets: SecretInfo[] }).secrets);
  }, []);
  useEffect(() => void load(), [load]);
  const run = async (outcome: Promise<string | undefined>) => {
    const error = await outcome;
    setProblem(error);
    await load();
    return error === undefined;
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        Tokens and keys your agents use by name, such as{" "}
        <code className="font-mono text-xs">$GITHUB_TOKEN</code> in a command.
        Core keeps them encrypted and never shows a value again; tool results
        show a value that slips out as{" "}
        <code className="font-mono text-xs">[secret NAME]</code>. A command's
        output is masked once it finishes, not while it streams.
      </p>
      <AddSecret
        taken={secrets?.map((item) => item.name) ?? []}
        onSave={(name, value) =>
          run(call("PUT", `/api/secrets/${name}`, { value }))
        }
      />
      {problem === undefined ? null : (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {secrets === undefined ? null : secrets.length === 0 ? (
        <EmptyState
          icon={<KeyRoundIcon />}
          title="No secrets yet"
          description="Add one above; agents see its name, never its value."
        />
      ) : (
        <SettingsGroup>
          {secrets.map((secret) => (
            <SecretRow
              key={secret.name}
              secret={secret}
              onReplace={(value) =>
                run(call("PUT", `/api/secrets/${secret.name}`, { value }))
              }
              onRename={(name) =>
                run(call("PATCH", `/api/secrets/${secret.name}`, { name }))
              }
              onDelete={() =>
                run(call("DELETE", `/api/secrets/${secret.name}`))
              }
            />
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}

function AddSecret({
  taken,
  onSave,
}: {
  taken: readonly string[];
  onSave: (name: string, value: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_");
  const valid = NAME.test(clean) && value !== "";
  const replaces = taken.includes(clean);
  return (
    <form
      aria-label="Add a secret"
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        void onSave(clean, value).then((ok) => {
          if (!ok) return;
          setName("");
          setValue("");
        });
      }}
    >
      <Input
        aria-label="Name"
        placeholder="GITHUB_TOKEN"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="w-48 font-mono text-xs"
        autoComplete="off"
        spellCheck={false}
      />
      <Input
        aria-label="Value"
        type="password"
        placeholder="Value"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="min-w-48 flex-1 font-mono text-xs"
        autoComplete="new-password"
      />
      <Button type="submit" size="sm" disabled={!valid}>
        {replaces ? "Replace" : "Add"}
      </Button>
    </form>
  );
}

function SecretRow({
  secret,
  onReplace,
  onRename,
  onDelete,
}: {
  secret: SecretInfo;
  onReplace: (value: string) => Promise<boolean>;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<"value" | "name">();
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const now = Date.now();
  const done = () => {
    setEditing(undefined);
    setDraft("");
  };
  const save = () => {
    if (editing === "value" && draft !== "")
      void onReplace(draft).then((ok) => ok && done());
    if (editing === "name") {
      const name = draft.trim().toUpperCase();
      if (NAME.test(name)) void onRename(name).then((ok) => ok && done());
    }
  };
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm">
      <KeyRoundIcon className="size-4 shrink-0 text-muted-foreground" />
      {editing === undefined ? (
        <>
          <span className="min-w-0 flex-1 truncate font-mono text-xs">
            {secret.name}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {secret.updatedAt === secret.createdAt ? "added" : "changed"}{" "}
            {ago(secret.updatedAt, now)}
          </span>
          {confirming ? (
            <span className="flex shrink-0 items-center gap-1 text-xs">
              Delete for good?
              <Button
                variant="destructive"
                size="sm"
                onClick={() => void onDelete()}
              >
                Delete
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirming(false)}
              >
                Keep
              </Button>
            </span>
          ) : (
            <span className="flex shrink-0 items-center gap-2">
              <RowAction
                label="Replace the value"
                onClick={() => setEditing("value")}
              >
                <RefreshCwIcon />
              </RowAction>
              <RowAction
                label="Rename"
                onClick={() => {
                  setDraft(secret.name);
                  setEditing("name");
                }}
              >
                <PencilIcon />
              </RowAction>
              <RowAction
                label={`Delete ${secret.name}`}
                destructive
                onClick={() => setConfirming(true)}
              >
                <Trash2Icon />
              </RowAction>
            </span>
          )}
        </>
      ) : (
        <form
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Input
            autoFocus
            aria-label={
              editing === "value"
                ? `New value for ${secret.name}`
                : `New name for ${secret.name}`
            }
            type={editing === "value" ? "password" : "text"}
            placeholder={editing === "value" ? "New value" : secret.name}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") done();
            }}
            className="min-w-0 flex-1 font-mono text-xs"
            autoComplete={editing === "value" ? "new-password" : "off"}
            spellCheck={false}
          />
          <RowAction label="Save" onClick={save}>
            <CheckIcon />
          </RowAction>
          <RowAction label="Cancel" onClick={done}>
            <XIcon />
          </RowAction>
        </form>
      )}
    </div>
  );
}
