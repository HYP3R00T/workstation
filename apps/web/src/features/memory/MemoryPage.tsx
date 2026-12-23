// Preferences, Memory: what is remembered (Known.tsx), what was learned, each with its way back and whether it helped, and how the learning goes on.
import type {
  LearnedChange,
  Learning,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Button,
  ErrorLine,
  IconButton,
  Section,
  SettingsGroup,
  SettingsRow,
  Spinner,
} from "@workstation/ui";
import { ChevronRightIcon, HistoryIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { ProposedChange } from "@/features/inbox/entry-cards.tsx";
import { proposalTitle } from "@/features/inbox/inbox-entries.ts";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { ago } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { decideProposal } from "@/state/inbox.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { Known } from "./Known.tsx";
import { MeaningRow } from "./MeaningRow.tsx";

export function MemoryPage({
  state,
  workspace,
}: {
  state: ProviderState | undefined;
  workspace: Workspace | undefined;
}) {
  const preferences = usePreferences();
  const { value, reload } = useFetched<Learning>(
    "/api/learning",
    0,
    `${preferences.value("learning.model")} ${preferences.value("models.background")}`,
  );
  const [problem, setProblem] = useState<string>();
  const learned = value?.learned ?? [];
  return (
    <div className="flex flex-col gap-8 py-2">
      <Known workspace={workspace} />
      <Section
        title="Learned"
        info="What was changed from your work. The count is how often it came up before the change, and since."
        count={learned.length}
        countLabel="changes"
      >
        <ErrorLine className="px-2">{problem}</ErrorLine>
        {value !== undefined && learned.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">Nothing yet.</p>
        ) : null}
        <ul className="flex flex-col gap-px">
          {learned.map((item) => (
            <Learned
              key={item.proposal.id}
              item={item}
              onUndo={async () => {
                setProblem(await decideProposal(item.proposal.id, "undo"));
                reload();
              }}
            />
          ))}
        </ul>
      </Section>
      <Section title="Learning">
        <SettingsGroup>
          <DeclaredRows
            keys={[
              "coordinator.learning",
              "habits.corrections",
              "learning.offers",
              "learning.review",
            ]}
          />
          <ReviewNow learning={value} onDone={reload} />
          <LearningModel state={state} learning={value} />
        </SettingsGroup>
      </Section>
      <Section title="Search">
        <SettingsGroup>
          <MeaningRow />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function Learned({
  item: { proposal, effect },
  onUndo,
}: {
  item: LearnedChange;
  onUndo: () => void;
}) {
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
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
          <span className="truncate">
            {proposal.note?.text ?? proposalTitle(proposal)}
          </span>
        </button>
        {effect === undefined ? null : (
          <span
            title={`In ${effect.days} days before the change, and since`}
            className={`shrink-0 text-xs tabular-nums ${effect.days > 0 && effect.since < effect.before ? "text-success" : "text-muted-foreground"}`}
          >
            {effect.days === 0
              ? `${effect.before} before`
              : `${effect.before} → ${effect.since}`}
          </span>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">
          {ago(proposal.decidedAt ?? proposal.createdAt, now)}
        </span>
        <IconButton label="Undo" onClick={onUndo}>
          <Undo2Icon />
        </IconButton>
      </div>
      {open ? (
        <div className="flex flex-col gap-2 px-8 pb-3 text-xs text-muted-foreground">
          <p>{proposal.reason}</p>
          <ProposedChange proposal={proposal} />
        </div>
      ) : null}
    </li>
  );
}

/** A review on request: what it finds waits in the Inbox. */
function ReviewNow({
  learning,
  onDone,
}: {
  learning: Learning | undefined;
  onDone: () => void;
}) {
  const now = useNow(60_000);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  const last = learning?.reviewedAt;
  const review = async () => {
    setBusy(true);
    const answer = await request<{ made: number }>(
      "POST",
      "/api/learning/review",
    );
    setBusy(false);
    setSaid(
      !answer.ok
        ? answer.problem
        : answer.value.made > 0
          ? `${answer.value.made} in your Inbox`
          : "Nothing to change",
    );
    onDone();
  };
  return (
    <SettingsRow
      label="Last review"
      hint={
        said ??
        learning?.missing ??
        (last === undefined ? "Never" : ago(last, now))
      }
    >
      <Button
        size="sm"
        variant="outline"
        disabled={busy || learning?.missing !== undefined}
        onClick={() => void review()}
      >
        {busy ? <Spinner /> : <HistoryIcon />}
        Review now
      </Button>
    </SettingsRow>
  );
}

function LearningModel({
  state,
  learning,
}: {
  state: ProviderState | undefined;
  learning: Learning | undefined;
}) {
  const preferences = usePreferences();
  const setting = settingDefinition("learning.model");
  if (setting === undefined) return null;
  const picked = String(preferences.value("learning.model") ?? "");
  const using = learning?.using;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="learning-model"
      info={setting.description}
    >
      <ModelSelect
        id="learning-model"
        label={setting.title}
        state={state}
        value={picked}
        none={
          picked !== "" || learning === undefined
            ? "Automatic"
            : `Automatic (${using?.slice(using.indexOf("/") + 1) ?? "none yet"})`
        }
        onChange={(next) => void preferences.set("learning.model", next)}
      />
    </SettingsRow>
  );
}
