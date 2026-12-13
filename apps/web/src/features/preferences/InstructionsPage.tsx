// Preferences › Instructions: every place text reaches a model, in the order the model sees it, then the
// texts Workstation sends at other moments. Workstation's own texts can be replaced for the whole machine; Reset goes
// back to the default, and a note says when a newer Workstation changed the default the owner's text replaced.
import type { PromptInfo, PromptList } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  Button,
  Chip,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ControlButton,
  FoldRow,
  KindMark,
  type RowKind,
  Section,
  Textarea,
} from "@workstation/ui";
import { cn } from "cn";
import {
  RotateCcwIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api.ts";

/** The texts sent at other moments than the system prompt, in this order. */
const MOMENTS = [
  "compaction.instructions",
  "reset.handoff",
  "subagent.preface",
  "check.failed",
  "reminder.delivery",
  "title.prompt",
] as const;

type SetBy = "You" | "Workstation" | "Found in files";

export function InstructionsPage({
  onTab,
}: {
  onTab: (tab: PreferenceTab) => void;
}) {
  const [list, setList] = useState<PromptList>();
  const [error, setError] = useState<string>();
  const read = useCallback(() => {
    void fetch("/api/prompts")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: PromptList | undefined) => setList(body))
      .catch(() => setError("Core did not answer. Is it running?"));
  }, []);
  useEffect(read, [read]);

  const save = async (id: string, text: string | null) => {
    setError(undefined);
    const response = await fetch("/api/prompts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompts: { [id]: text } }),
    }).catch(() => undefined);
    if (response?.ok) setList((await response.json()) as PromptList);
    else setError("The text could not be saved.");
  };
  const prompt = (id: string) => list?.prompts.find((item) => item.id === id);
  const skills = prompt("skills.preface");
  const jump = (tab: PreferenceTab, label: string) => (
    <button
      type="button"
      onClick={() => onTab(tab)}
      className="flex w-fit items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted/60"
    >
      <SquareArrowOutUpRightIcon className="size-3.5 text-muted-foreground" />
      {label}
    </button>
  );
  const moments = MOMENTS.flatMap((id) => prompt(id) ?? []);

  return (
    <div className="flex flex-col gap-6 py-2">
      {error === undefined ? null : (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <Section title="In every request">
        <Row
          kind="jump"
          title="Tool descriptions"
          setBy="You"
          where="Sent with the tools a conversation has switched on."
        >
          {jump("tools", "Edit on the Tools page")}
        </Row>
        <Row
          kind="view"
          title="Code mode's tool list"
          setBy="Workstation"
          where="While code mode is on: the tools its scripts can call, written for each request."
        >
          <Note>
            Written for each request from the tools the scripts can call. It
            cannot be replaced.
          </Note>
        </Row>
        <Row
          kind="edit"
          title="Skills list"
          setBy="Found in files"
          where="While load_skill is on: each skill's name, description and path, after the text below."
        >
          {skills === undefined ? null : (
            <PromptEditor prompt={skills} onSave={save} />
          )}
          {jump("skills", "Choose skills")}
        </Row>
        <Row
          kind="view"
          title="Folder files"
          setBy="Found in files"
          where="AGENTS.md, or else CLAUDE.md, in a conversation's folder and each folder above it."
        >
          <Note>
            AGENTS.md, or else CLAUDE.md, in a conversation's folder and in each
            folder above it up to the repository's root. They are read again for
            every request; edit the files themselves.
          </Note>
        </Row>
        <Row
          kind="view"
          title="Workstation"
          setBy="Workstation"
          where="Where the conversation runs, then its project, section and folders."
        >
          {list === undefined ? null : (
            <p className="rounded-md bg-muted/50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
              {list.workstation}
            </p>
          )}
        </Row>
        <Row
          kind="edit"
          title="Your instructions for every conversation"
          setBy="You"
          where="Every conversation gets these, the coordinator too."
        >
          {list === undefined ? null : (
            <Everyone text={list.everyone} onSaved={read} />
          )}
        </Row>
        <Row
          kind="jump"
          title="Coordinator, project, section and conversation"
          setBy="You"
          where="Each conversation's own layers."
        >
          <Note>
            Edited in the setup sidebar's Instructions section, on the
            coordinator's page and in the project dialog.
          </Note>
          {jump("coordinator", "Open the coordinator's page")}
        </Row>
      </Section>
      <Section title="At other moments">
        {moments.map((item) => (
          <Row
            key={item.id}
            kind="edit"
            title={item.title}
            setBy="Workstation"
            where={item.where}
            changed={item.changed}
          >
            <PromptEditor prompt={item} onSave={save} />
          </Row>
        ))}
      </Section>
    </div>
  );
}

function Note({ children }: { children: string }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

/** One row; every row opens, and the mark at its end says to what: Edit, View or Jump. */
function Row({
  kind,
  title,
  setBy,
  where,
  changed = false,
  children,
}: {
  kind: RowKind;
  title: string;
  setBy: SetBy;
  where: string;
  changed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <FoldRow
      title={title}
      titleClassName="w-80 shrink-0"
      meta={<span className="font-sans">{where}</span>}
      hint={`${setBy}. ${where}`}
      label={title}
      status={changed ? <Chip tone="accent">Changed</Chip> : undefined}
      trailing={<KindMark kind={kind} />}
    >
      {children}
    </FoldRow>
  );
}

/** One of Workstation's texts: the one in effect, editable, with Reset and the default beside it when changed. */
function PromptEditor({
  prompt,
  onSave,
}: {
  prompt: PromptInfo;
  onSave: (id: string, text: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(prompt.text);
  useEffect(() => setDraft(prompt.text), [prompt.text]);
  const dirty = draft !== prompt.text;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty)
          void onSave(prompt.id, draft === prompt.default ? null : draft);
      }}
    >
      {prompt.defaultChanged ? (
        <p className="text-xs text-primary">
          Workstation's default changed since you replaced it. Compare below,
          then keep yours or Reset.
        </p>
      ) : null}
      <Textarea
        value={draft}
        placeholder="Empty: nothing is sent"
        onChange={(event) => setDraft(event.target.value)}
        className="max-h-96 min-h-16 font-mono text-xs leading-relaxed md:text-xs"
        aria-label={prompt.title}
      />
      {prompt.variables.length === 0 ? null : (
        <p className="text-xs text-muted-foreground">
          Filled in: {prompt.variables.map((name) => `{${name}}`).join(", ")}
        </p>
      )}
      {prompt.changed ? (
        <Collapsible className="text-xs text-muted-foreground">
          <CollapsibleTrigger className="cursor-pointer hover:text-foreground">
            Show Workstation's default
          </CollapsibleTrigger>
          <CollapsibleContent>
            <p
              className={cn(
                "mt-1 rounded-md bg-muted/60 p-2 font-mono whitespace-pre-wrap",
                prompt.default === "" && "italic",
              )}
            >
              {prompt.default === "" ? "Nothing" : prompt.default}
            </p>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      <div className="flex justify-end gap-1">
        {prompt.changed ? (
          <ControlButton
            label="Reset to default"
            type="button"
            onClick={() => void onSave(prompt.id, null)}
          >
            <RotateCcwIcon />
          </ControlButton>
        ) : null}
        {dirty ? (
          <>
            <ControlButton
              label="Revert changes"
              type="button"
              onClick={() => setDraft(prompt.text)}
            >
              <Undo2Icon />
            </ControlButton>
            <Button type="submit" size="xs">
              Save
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}

/** The owner's instructions for every conversation, saved with `PUT /api/instructions`. */
function Everyone({ text, onSaved }: { text: string; onSaved: () => void }) {
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string>();
  useEffect(() => setDraft(text), [text]);
  const dirty = draft !== text;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void call("PUT", "/api/instructions", { instructions: draft }).then(
          (failed) => (failed === undefined ? onSaved() : setError(failed)),
        );
      }}
    >
      <Textarea
        value={draft}
        placeholder="None"
        onChange={(event) => setDraft(event.target.value)}
        className="max-h-96 min-h-16 text-xs leading-relaxed md:text-xs"
        aria-label="Instructions for every conversation"
      />
      {error === undefined ? null : (
        <p className="text-xs text-destructive">{error}</p>
      )}
      {dirty ? (
        <div className="flex justify-end gap-1">
          <ControlButton
            label="Revert changes"
            type="button"
            onClick={() => setDraft(text)}
          >
            <Undo2Icon />
          </ControlButton>
          <Button type="submit" size="xs">
            Save
          </Button>
        </div>
      ) : null}
    </form>
  );
}
