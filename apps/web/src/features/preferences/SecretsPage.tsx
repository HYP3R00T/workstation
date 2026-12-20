// Preferences, Secrets: values agents use by name without seeing them. A value goes in and never comes back out: the
// page shows names and dates, and lets the owner add, replace, rename and delete. Agents get them as environment
// variables in bash, and Core masks any value that shows up in a tool's result. The machine's secrets are for every
// project; a project's own (SecretsList with a project, on its page) are for its conversations and win on a shared
// name. This page lists which projects have their own.
import type { SecretInfo, Workspace } from "@workstation/protocol";
import {
  Button,
  ComingSoonBadge,
  ComingSoonRow,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconButton,
  Input,
  Section,
  SettingsGroup,
  SettingsRow,
  Switch,
} from "@workstation/ui";
import {
  ArrowUpRightIcon,
  CheckIcon,
  KeyRoundIcon,
  PencilIcon,
  RefreshCwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { openProjectSettings } from "@/features/projects/open.ts";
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

export function SecretsPage({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const [machine, setMachine] = useState<string[]>([]);
  return (
    <div className="flex flex-col gap-10">
      <Section
        title="Secrets"
        line={
          <>
            Tokens and keys your agents use by name, such as{" "}
            <code className="font-mono text-xs">$GITHUB_TOKEN</code> in a
            command. Core keeps them encrypted and never shows a value again;
            tool results show a value that slips out as{" "}
            <code className="font-mono text-xs">[secret NAME]</code>. A
            command's output is masked once it finishes, not while it streams.
          </>
        }
      >
        <h4 className="text-sm font-medium">
          On this machine{" "}
          <span className="font-normal text-muted-foreground">
            Every project can use these
          </span>
        </h4>
        <SecretsList onNames={setMachine} />
      </Section>
      <ProjectSecrets workspace={workspace} machine={machine} />
      <Section
        title="Hide personal data from models"
        badge={<ComingSoonBadge />}
        line="Names, emails and IDs are swapped for placeholders before anything reaches a model, and swapped back in the answer."
      >
        <SettingsGroup>
          <ComingSoonRow
            label="Hide personal data"
            hint="Off until it is built: models see what you send."
            preview={<Switch aria-label="Hide personal data" />}
          />
        </SettingsGroup>
      </Section>
    </div>
  );
}

/**
 * The secrets of the machine, or of one project: add, replace, rename and delete. A project's are used only in its
 * conversations, and one with a machine secret's name wins there.
 */
export function SecretsList({
  project,
  onNames,
}: {
  project?: string;
  /** Told the names whenever they are read. */
  onNames?: (names: string[]) => void;
}) {
  const [secrets, setSecrets] = useState<SecretInfo[]>();
  const [problem, setProblem] = useState<string>();
  const scope =
    project === undefined ? "" : `?project=${encodeURIComponent(project)}`;
  const load = useCallback(async () => {
    const response = await fetch(`/api/secrets${scope}`).catch(() => undefined);
    if (response?.ok !== true) {
      setProblem("Core did not answer with the secrets.");
      return;
    }
    const list = ((await response.json()) as { secrets: SecretInfo[] }).secrets;
    setSecrets(list);
    onNames?.(list.map((item) => item.name));
  }, [scope, onNames]);
  useEffect(() => void load(), [load]);
  const run = async (outcome: Promise<string | undefined>) => {
    const error = await outcome;
    setProblem(error);
    await load();
    return error === undefined;
  };
  const path = (name: string) => `/api/secrets/${name}${scope}`;
  return (
    <div className="flex flex-col gap-3">
      <AddSecret
        taken={secrets?.map((item) => item.name) ?? []}
        onSave={(name, value) => run(call("PUT", path(name), { value }))}
      />
      {problem === undefined ? null : (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {secrets === undefined ? null : secrets.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <KeyRoundIcon />
            </EmptyMedia>
            <EmptyTitle>No secrets yet</EmptyTitle>
            <EmptyDescription>
              {project === undefined
                ? "Add one above; agents see its name, never its value."
                : "Add one above for this project's conversations only."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <SettingsGroup>
          {secrets.map((secret) => (
            <SecretRow
              key={secret.name}
              secret={secret}
              onReplace={(value) =>
                run(call("PUT", path(secret.name), { value }))
              }
              onRename={(name) =>
                run(call("PATCH", path(secret.name), { name }))
              }
              onDelete={() => run(call("DELETE", path(secret.name)))}
            />
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}

/** Each project that has secrets of its own, by name only; they are set on the project's page. */
function ProjectSecrets({
  workspace,
  machine,
}: {
  workspace: Workspace | undefined;
  machine: readonly string[];
}) {
  const [found, setFound] =
    useState<{ id: string; name: string; secrets: string[] }[]>();
  const projects = workspace?.projects ?? [];
  const key = projects.map((project) => project.id).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the project ids are the reason to read again
  useEffect(() => {
    let live = true;
    void Promise.all(
      projects.map(async (project) => {
        const response = await fetch(
          `/api/secrets?project=${encodeURIComponent(project.id)}`,
        ).catch(() => undefined);
        const list =
          response?.ok === true
            ? ((await response.json()) as { secrets: SecretInfo[] }).secrets
            : [];
        return {
          id: project.id,
          name: project.name,
          secrets: list.map((item) => item.name),
        };
      }),
    ).then((all) => {
      if (live) setFound(all.filter((item) => item.secrets.length > 0));
    });
    return () => {
      live = false;
    };
  }, [key]);
  return (
    <Section
      title="Projects with their own"
      line="Set on each project's page. With the same name, the project's value wins in its conversations."
    >
      {found === undefined ? null : found.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No project has secrets of its own.
        </p>
      ) : (
        <SettingsGroup>
          {found.flatMap((project) =>
            project.secrets.map((name) => (
              <SettingsRow
                key={`${project.id}:${name}`}
                label={name}
                hint={`${project.name} · ${machine.includes(name) ? "overrides the one on this machine" : "its own value"}`}
              >
                <IconButton
                  label={`Open ${project.name}`}
                  onClick={() => openProjectSettings(project.id)}
                >
                  <ArrowUpRightIcon />
                </IconButton>
              </SettingsRow>
            )),
          )}
        </SettingsGroup>
      )}
    </Section>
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
              <IconButton
                label="Replace the value"
                onClick={() => setEditing("value")}
              >
                <RefreshCwIcon />
              </IconButton>
              <IconButton
                label="Rename"
                onClick={() => {
                  setDraft(secret.name);
                  setEditing("name");
                }}
              >
                <PencilIcon />
              </IconButton>
              <IconButton
                label={`Delete ${secret.name}`}
                danger
                onClick={() => setConfirming(true)}
              >
                <Trash2Icon />
              </IconButton>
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
          <IconButton label="Save" onClick={save}>
            <CheckIcon />
          </IconButton>
          <IconButton label="Cancel" onClick={done}>
            <XIcon />
          </IconButton>
        </form>
      )}
    </div>
  );
}
