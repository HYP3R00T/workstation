// Preferences › Advanced › Instructions: every place text reaches a model, in the order the model sees it, then the
// texts Workstation sends at other moments. Workstation's own texts can be replaced for the whole machine; Reset goes
// back to the default, and a note says when a newer Workstation changed the default the owner's text replaced.
import type { PromptInfo, PromptList } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { cn } from "cn";
import { ChevronRightIcon, RotateCcwIcon, Undo2Icon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { call } from "@/lib/api.ts";

type SetBy = "Workstation" | "You" | "Found";

/** The texts sent at other moments than the system prompt, in this order. */
const MOMENTS = [
  "compaction.instructions",
  "reset.handoff",
  "subagent.preface",
  "check.failed",
  "reminder.delivery",
  "title.prompt",
] as const;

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
  const link = (tab: PreferenceTab, label: string) => (
    <Button size="xs" variant="secondary" onClick={() => onTab(tab)}>
      {label}
    </Button>
  );
  const skills = prompt("skills.preface");

  return (
    <div className="flex flex-col gap-1 py-2">
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <h2 className="pt-3 text-sm font-medium">The system prompt</h2>
      <Row
        n={1}
        title="Tool descriptions"
        setBy="You"
        where="Sent with the tools a conversation has switched on."
      >
        {link("tools", "Edit on the Tools page")}
      </Row>
      <Row
        n={2}
        title="Code mode's tool list"
        setBy="Workstation"
        where="While code mode is on: the tools its scripts can call, written for each request. It cannot be replaced."
      />
      <Row
        n={3}
        title="Skills list"
        setBy="Found"
        where="While load_skill is on: each skill's name, description and path, after the text below."
      >
        {skills === undefined ? null : (
          <PromptEditor prompt={skills} onSave={save} />
        )}
        <div>{link("skills", "Choose skills")}</div>
      </Row>
      <Row
        n={4}
        title="Folder files"
        setBy="Found"
        where="AGENTS.md, or else CLAUDE.md, in a conversation's folder and each folder above it up to the repository's root. Read again for every request; edit the files themselves."
      />
      <Row
        n={5}
        title="Workstation"
        setBy="Workstation"
        where="Where the conversation runs, then its project, section and folders."
      >
        {list === undefined ? null : (
          <p className="rounded-md bg-muted/60 p-2 text-xs leading-relaxed whitespace-pre-wrap">
            {list.workstation}
          </p>
        )}
      </Row>
      <Row
        n={6}
        title="Your instructions for every conversation"
        setBy="You"
        where="Every conversation gets these, the coordinator too."
      >
        {list === undefined ? null : (
          <Everyone text={list.everyone} onSaved={read} />
        )}
      </Row>
      <Row
        n={7}
        title="Coordinator, project, section and conversation"
        setBy="You"
        where="Each conversation's own layers, edited in the sidebar's Instructions section, the coordinator's page and the project dialog."
      />
      <h2 className="pt-5 text-sm font-medium">At other moments</h2>
      {MOMENTS.map((id, index) => {
        const item = prompt(id);
        return item === undefined ? null : (
          <Row
            key={id}
            n={8 + index}
            title={item.title}
            setBy="Workstation"
            where={item.where}
            changed={item.changed}
          >
            <PromptEditor prompt={item} onSave={save} />
          </Row>
        );
      })}
    </div>
  );
}

function Row({
  n,
  title,
  setBy,
  where,
  changed = false,
  children,
}: {
  n: number;
  title: string;
  setBy: SetBy;
  where: string;
  changed?: boolean;
  children?: ReactNode;
}) {
  const head = (
    <span className="flex min-w-0 flex-1 items-start gap-2">
      <span className="w-5 shrink-0 pt-px text-right text-xs text-muted-foreground tabular-nums">
        {n}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm">
          {title}
          <Badge variant="secondary">{setBy}</Badge>
          {changed ? <Badge variant="outline">Changed</Badge> : null}
        </span>
        <span className="block text-xs text-muted-foreground">{where}</span>
      </span>
    </span>
  );
  if (children === undefined)
    return (
      <div className="flex items-start gap-1.5 rounded-md py-1.5 pr-1.5 pl-6">
        {head}
      </div>
    );
  return (
    <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
      <CollapsibleTrigger className="group/trigger flex w-full items-start gap-1.5 py-1.5 pr-1.5 pl-1.5 text-left">
        <ChevronRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
        {head}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-2 pr-1.5 pb-3 pl-14">{children}</div>
      </CollapsibleContent>
    </Collapsible>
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
