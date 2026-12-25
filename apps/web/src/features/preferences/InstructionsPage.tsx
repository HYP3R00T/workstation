// Preferences › Instructions: every place text reaches a model, in the order the model sees it: what is found and
// listed for each request, then the five parts of the instructions (base, you, profile, place, state). Workstation's
// own texts are fixed; the owner's are edited here or on the page a row jumps to. See docs/designs/agents.md.

import type { PromptList } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  Button,
  ErrorLine,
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
import { type ReactNode, useState } from "react";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { draftOf, useDraft } from "@/state/drafts.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { SavedPromptList } from "./SavedPromptList.tsx";

/** Where the words for every conversation are kept until they are saved. */
const EVERYONE = "instructions.everyone";

type SetBy = "You" | "Workstation" | "Found in files";

export function InstructionsPage({
  onTab,
}: {
  onTab: (tab: PreferenceTab) => void;
}) {
  const {
    value: list,
    failed,
    reload,
  } = useFetched<PromptList>("/api/prompts");
  const onClaudeCode = useOnClaudeCode();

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
      {failed ? (
        <ErrorLine className="px-2">
          Core did not answer. Is it running?
        </ErrorLine>
      ) : null}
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
        {onClaudeCode ? null : (
          <Row
            kind="jump"
            title="Agents list"
            setBy="Found in files"
            where="Only for a profile that lists agents, such as a project's Lead."
          >
            {jump("agentdefs", "Open Agents")}
          </Row>
        )}
        <Row
          kind="jump"
          title="Tools that are switched off"
          setBy="Workstation"
          where="One line per group, so the agent says what it needs instead of pretending."
        >
          {jump("tools", "Open Tools")}
        </Row>
        {onClaudeCode ? null : (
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
        )}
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
          open={draftOf(EVERYONE) !== undefined}
        >
          {list === undefined ? null : (
            <Everyone text={list.everyone} onSaved={reload} />
          )}
        </Row>
        <Row
          kind="jump"
          title="3. Profile"
          setBy="Found in files"
          where="Who the agent is here: Athena, a Lead, a worker, or an agent of yours. A plain conversation has none."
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
          where="What changes as work goes on: the project's status note and notes."
        >
          <Note>
            Written by Workstation from the project's status note and its notes
            file. A conversation's setup sidebar shows the whole prompt it was
            last sent.
          </Note>
        </Row>
      </Section>
      <SavedPromptList />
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
  open = false,
  children,
}: {
  kind: RowKind;
  /** Whether it starts open. */
  open?: boolean;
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
      defaultOpen={open}
      trailing={<KindMark kind={kind} />}
    >
      {children}
    </ListRow>
  );
}

/** The owner's instructions for every conversation, saved with `PUT /api/instructions`. */
function Everyone({ text, onSaved }: { text: string; onSaved: () => void }) {
  const [draft, setDraft, revert] = useDraft(EVERYONE, text);
  const [error, setError] = useState<string>();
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
          <IconButton label="Revert changes" type="button" onClick={revert}>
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
