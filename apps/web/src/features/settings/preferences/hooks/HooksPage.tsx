// Preferences › Hooks: Workstation's, the owner's and each project's, and below them Claude Code's, only listed
// (ClaudeHooks.tsx). Those of Workstation have a switch, what each did last, and a try on something that happened before. Switching one on is a yes to
// its file as it is shown here. The design is docs/develop/hooks.md.
import type { HookInfo, HookList } from "@workstation/protocol";
import {
  Button,
  ErrorLine,
  IconButton,
  Input,
  Section,
  Textarea,
} from "@workstation/ui";
import { PlusIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useFormDraft, useOpenEditor } from "@/state/drafts/drafts.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { ClaudeHooks } from "./ClaudeHooks.tsx";
import { HookRow } from "./HookRow.tsx";

const TEMPLATE = `---
description: Asks before a message with my address goes out.
on: before-prompt
do: decision
then: ask
say: This holds your address.
---
Does this message contain my home address, 12 Elm Street?
`;

type HookFile = { name?: string; text: string };

const hookDraftKey = ({ name }: HookFile) => `hook:${name ?? ""}`;

export function HooksPage() {
  return (
    <>
      <OwnHooks />
      {useClaudeHere() ? <ClaudeHooks /> : null}
    </>
  );
}

function OwnHooks() {
  const { value, failed, reload } = useFetched<HookList>("/api/hooks", 5000);
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [editing, setEditing] = useOpenEditor<HookFile>(
    "hook.open",
    hookDraftKey,
  );

  const run = async (method: string, path: string, body?: unknown) => {
    const refused = await call(method, path, body);
    setProblem(refused);
    reload();
    return refused;
  };
  if (editing !== undefined)
    return (
      <HookEditor
        start={editing}
        onSave={(name, text) => call("PUT", "/api/hooks", { name, text })}
        onClose={() => {
          setEditing(undefined);
          reload();
        }}
      />
    );
  const hooks = value?.hooks ?? [];
  const projects = [...new Set(hooks.flatMap(({ project }) => project ?? []))];
  const row = (hook: HookInfo) => (
    <HookRow
      key={hook.key}
      hook={hook}
      onSwitch={(on) =>
        void run("PUT", "/api/hooks/switch", {
          key: hook.key,
          hash: hook.hash,
          on,
        })
      }
      onTried={reload}
      {...(hook.project !== undefined
        ? {}
        : {
            onEdit: () => setEditing({ name: hook.name, text: hook.text }),
            onRemove: () =>
              setConfirm({
                title: `Delete "${hook.name}"?`,
                description: "Its file is deleted.",
                confirm: "Delete",
                run: () =>
                  run(
                    "DELETE",
                    `/api/hooks?key=${encodeURIComponent(hook.key)}`,
                  ),
              }),
          })}
    />
  );
  const own = hooks.filter((hook) => hook.project === undefined);
  return (
    <div className="flex flex-col gap-6 py-2">
      {failed && problem === undefined ? (
        <ErrorLine className="px-2">Core did not answer.</ErrorLine>
      ) : null}
      <ErrorLine className="px-2">{problem}</ErrorLine>
      <Section
        foldId="hooks-own"
        title="Yours"
        info={`Small files that act at a set moment, on Claude Code and on pi. On Claude Code, after-tool cannot change the result of writing a file, only add to it, and before-summary holds only while there is room. They are in ${value?.folder ?? "your folder"}. Switching one on agrees to it as it is now: a change asks again.`}
        count={`${own.filter((hook) => hook.state === "on").length}/${own.length}`}
        countLabel="hooks, and how many are on"
        actions={
          <>
            <IconButton label="Look again" onClick={reload}>
              <RefreshCwIcon />
            </IconButton>
            <IconButton
              label="New hook"
              onClick={() => setEditing({ text: TEMPLATE })}
            >
              <PlusIcon />
            </IconButton>
          </>
        }
      >
        {value !== undefined && own.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">No hooks yet.</p>
        ) : null}
        {own.map(row)}
      </Section>
      {projects.map((project) => {
        const theirs = hooks.filter((hook) => hook.project === project);
        return (
          <Section
            key={project}
            foldId={`hooks-${project}`}
            title={project}
            info="These came with a project's or a studio's files. Read one before you switch it on: a command runs as you."
            count={`${theirs.filter((hook) => hook.state === "on").length}/${theirs.length}`}
            countLabel="hooks, and how many are on"
          >
            {theirs.map(row)}
          </Section>
        );
      })}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}

/** One of the owner's hooks as its file. */
function HookEditor({
  start,
  onSave,
  onClose,
}: {
  start: HookFile;
  onSave: (name: string, text: string) => Promise<string | undefined>;
  onClose: () => void;
}) {
  const [{ name, text }, setDraft, drop] = useFormDraft(
    hookDraftKey(start),
    { name: start.name ?? "", text: start.text },
    start.text,
  );
  const close = () => {
    drop();
    onClose();
  };
  const [problem, setProblem] = useState<string>();
  return (
    <form
      className="flex flex-col gap-3 py-2"
      onSubmit={async (event) => {
        event.preventDefault();
        const refused = await onSave(name.trim(), text);
        if (refused === undefined) close();
        else setProblem(refused);
      }}
    >
      <Input
        aria-label="Name"
        placeholder="home-address"
        value={name}
        disabled={start.name !== undefined}
        required
        onChange={(event) => {
          const name = event.target.value;
          setDraft((now) => ({ ...now, name }));
        }}
        className="max-w-xs"
      />
      <Textarea
        aria-label="Hook file"
        value={text}
        spellCheck={false}
        onChange={(event) => {
          const text = event.target.value;
          setDraft((now) => ({ ...now, text }));
        }}
        className="min-h-80 font-mono text-xs"
      />
      <ErrorLine>{problem}</ErrorLine>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Save
        </Button>
      </div>
    </form>
  );
}
