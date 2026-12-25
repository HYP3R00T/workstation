// What is remembered, in one place: Athena's notes, each project's, and what Athena wrote down at length. Each can be
// corrected and deleted, and says where it came from.
import type { MemoryTopic, Workspace } from "@workstation/protocol";
import {
  ErrorLine,
  IconButton,
  Input,
  Section,
  Textarea,
} from "@workstation/ui";
import { ChevronRightIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { ago } from "@/lib/ago.ts";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { useSavedText } from "@/state/drafts.ts";
import { Notes, notesFor } from "./Notes.tsx";

export function Known({ workspace }: { workspace: Workspace | undefined }) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const name = workspace?.profile.name ?? "Athena";
  const projects = (workspace?.projects ?? []).filter(
    ({ id }) => notesFor(workspace, id, wanted).length > 0,
  );
  const about = workspace?.personalization;
  return (
    <>
      <Input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search what is remembered"
        aria-label="Search what is remembered"
      />
      <Section
        title={`What ${name} knows`}
        info={`In ${name}'s instructions on every turn, and never sent to a project. What you say about yourself is under Personalization${about === undefined ? "" : ", which every agent reads"}.`}
        count={notesFor(workspace, "global").length}
        countLabel="notes"
      >
        <Notes workspace={workspace} scope="global" search={wanted} origins />
      </Section>
      <Topics search={wanted} />
      {projects.map((project) => (
        <Section
          key={project.id}
          title={project.name}
          info="Every agent in this project reads these."
          count={notesFor(workspace, project.id).length}
          countLabel="notes"
          foldId={`memory.${project.id}`}
        >
          <Notes
            workspace={workspace}
            scope={project.id}
            search={wanted}
            origins
          />
        </Section>
      ))}
    </>
  );
}

function Topics({ search }: { search: string }) {
  const { value, reload } = useFetched<MemoryTopic[]>("/api/memory/topics");
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const shown = (value ?? []).filter(({ name, text }) =>
    `${name} ${text}`.toLowerCase().includes(search),
  );
  if (shown.length === 0) return null;
  const change = async (run: Promise<string | undefined>) => {
    const failed = await run;
    setProblem(failed);
    reload();
    return failed;
  };
  const at = (name: string) => `/api/memory/topics/${encodeURIComponent(name)}`;
  return (
    <Section
      title="In more detail"
      info="Files read only when a task needs them."
      count={value?.length}
      countLabel="files"
    >
      <ErrorLine className="px-2">{problem}</ErrorLine>
      <ul className="flex flex-col gap-px">
        {shown.map((topic) => (
          <Topic
            key={`${topic.name} ${topic.changedAt}`}
            topic={topic}
            onSave={(text) =>
              void change(call("PUT", at(topic.name), { text }))
            }
            onDelete={() =>
              setConfirm({
                title: `Delete ${topic.name}?`,
                description: "This cannot be undone.",
                confirm: "Delete",
                run: () => change(call("DELETE", at(topic.name))),
              })
            }
          />
        ))}
      </ul>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </Section>
  );
}

function Topic({
  topic,
  onSave,
  onDelete,
}: {
  topic: MemoryTopic;
  onSave: (text: string) => void;
  onDelete: () => void;
}) {
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const { text, setText, ...leaving } = useSavedText(
    `topic:${topic.name}`,
    topic.text,
    (next) => {
      if (next.trim() !== "") onSave(next);
    },
  );
  return (
    <li className="rounded-lg hover:bg-muted/50">
      <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
          />
          <span className="truncate">{topic.name}</span>
        </button>
        <span className="shrink-0 text-xs text-muted-foreground">
          {ago(topic.changedAt, now)}
        </span>
        <IconButton label={`Delete ${topic.name}`} onClick={onDelete}>
          <Trash2Icon />
        </IconButton>
      </div>
      {open ? (
        <div className="px-8 pb-3">
          <Textarea
            value={text}
            aria-label={topic.name}
            onChange={(event) => setText(event.target.value)}
            {...leaving}
            className="max-h-96 font-mono text-xs"
          />
        </div>
      ) : null}
    </li>
  );
}
