// Preferences › Instructions: every place text reaches a model, in the order the model sees it: what is found and
// listed for each request, then the five parts of the instructions (base, you, profile, place, state). Workstation's
// own texts are fixed; the owner's are edited here or on the page a row jumps to. See docs/discovery/primitives.md.
import type { PromptList } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  Button,
  Hint,
  IconButton,
  ListRow,
  Section,
  Textarea,
} from "@workstation/ui";
import {
  EyeIcon,
  PencilIcon,
  SquareArrowOutUpRightIcon,
  Undo2Icon,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api.ts";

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

  return (
    <div className="flex flex-col gap-6 py-2">
      {error === undefined ? null : (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <Section
        title="Found and listed"
        info="Read from files and switches for each request. These come first in the prompt."
      >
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
          kind="jump"
          title="Skills list"
          setBy="Found in files"
          where="While read is on: one line per skill, under its folder. The model reads a skill's SKILL.md to use it."
        >
          {jump("skills", "Choose skills")}
        </Row>
        <Row
          kind="jump"
          title="Agents list"
          setBy="Found in files"
          where="Only for a profile that lists agents, such as a project's coordinator."
        >
          {jump("agentdefs", "Open Agents")}
        </Row>
        <Row
          kind="jump"
          title="Tools that are switched off"
          setBy="Workstation"
          where="One line per group, so the agent says what it needs instead of pretending."
        >
          {jump("tools", "Open Tools")}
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
      </Section>
      <Section
        title="Instructions"
        info="In this order, general before specific. Where two parts disagree, the later one wins."
      >
        <Row
          kind="view"
          title="1. Base"
          setBy="Workstation"
          where="The same for every agent: what Workstation is, how to work, how to read a message."
        >
          {list === undefined ? null : (
            <p className="rounded-md bg-muted/50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
              {list.workstation}
            </p>
          )}
        </Row>
        <Row
          kind="jump"
          title="2. You: personalization"
          setBy="You"
          where="Your style, traits and what agents should know about you."
        >
          {jump("personalization", "Open Personalization")}
        </Row>
        <Row
          kind="edit"
          title="2. You: for every conversation"
          setBy="You"
          where="Every conversation gets these, Athena too."
        >
          {list === undefined ? null : (
            <Everyone text={list.everyone} onSaved={read} />
          )}
        </Row>
        <Row
          kind="jump"
          title="3. Profile"
          setBy="Found in files"
          where="Who the agent is here: Athena, a coordinator, a worker, or an agent of yours. A plain conversation has none."
        >
          {jump("agentdefs", "Open Agents")}
        </Row>
        <Row
          kind="view"
          title="4. Place"
          setBy="You"
          where="The project and its folders, then the project's, section's and conversation's own instructions."
        >
          <Note>
            Edited on the project's settings page and in a conversation's setup
            sidebar, under Instructions.
          </Note>
        </Row>
        <Row
          kind="view"
          title="5. State"
          setBy="Workstation"
          where="What changes as work goes on: the project's status note and notes, and the mode's rule."
        >
          <Note>
            Written by Workstation from the project's status note, its notes
            file and the conversation's mode. A conversation's setup sidebar
            shows the whole prompt it was last sent.
          </Note>
        </Row>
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
  children,
}: {
  kind: RowKind;
  title: string;
  setBy: SetBy;
  where: string;
  children: React.ReactNode;
}) {
  return (
    <ListRow
      title={title}
      titleClassName="w-80 shrink-0"
      meta={<span className="font-sans">{where}</span>}
      hint={`${setBy}. ${where}`}
      label={title}
      trailing={<KindMark kind={kind} />}
    >
      {children}
    </ListRow>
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
          <IconButton
            label="Revert changes"
            type="button"
            onClick={() => setDraft(text)}
          >
            <Undo2Icon />
          </IconButton>
          <Button type="submit" size="xs">
            Save
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** What opening a row gives: something to edit, something to read, or a way to the page where it is edited. */
type RowKind = "edit" | "view" | "jump";

const KINDS: Record<RowKind, { icon: ReactNode; label: string }> = {
  edit: { icon: <PencilIcon />, label: "Opens to edit" },
  view: { icon: <EyeIcon />, label: "Opens to read; cannot be edited here" },
  jump: {
    icon: <SquareArrowOutUpRightIcon />,
    label: "Edited on another page",
  },
};

/** The icon that tells, before a row is opened, what is inside. */
function KindMark({ kind }: { kind: RowKind }) {
  const { icon, label } = KINDS[kind];
  return (
    <Hint
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="flex size-7 items-center justify-center text-muted-foreground [&>svg]:size-3.5"
        />
      }
    >
      {icon}
    </Hint>
  );
}
