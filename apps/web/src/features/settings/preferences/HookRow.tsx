// One hook: when it runs, its switch and state, opening to its file, its last runs and a try.
import type { HookInfo, HookRun, HookSample } from "@workstation/protocol";
import {
  Badge,
  Hint,
  IconButton,
  ListRow,
  SettingSelect,
} from "@workstation/ui";
import { PencilIcon, PlayIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { HookFile } from "@/features/agent/switches/HookFile.tsx";
import { agoPhrase } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

const EFFECTS: Record<HookRun["effect"], string> = {
  none: "Let it pass",
  add: "Added",
  change: "Changed it",
  stop: "Stopped it",
  ask: "Asked",
  failed: "Failed",
};

export function HookRow({
  hook,
  onSwitch,
  onTried,
  onEdit,
  onRemove,
}: {
  hook: HookInfo;
  onSwitch: (on: boolean) => void;
  onTried: () => void;
  onEdit?: () => void;
  onRemove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const last = hook.runs.find((run) => run.tried !== true);
  return (
    <ListRow
      title={hook.name}
      hint={hook.description}
      label={`${hook.name} details`}
      muted={hook.state !== "on"}
      onOpenChange={setOpen}
      status={
        <>
          {hook.problem !== undefined ? (
            <Hint label={hook.problem} render={<Badge variant="destructive" />}>
              Problem
            </Hint>
          ) : hook.state === "changed" ? (
            <Hint
              label="Its file changed since you switched it on, so it does not run."
              render={<Badge variant="destructive" />}
            >
              Changed
            </Hint>
          ) : hook.state === "on" && last?.effect === "failed" ? (
            <Hint label={last.text} render={<Badge variant="destructive" />}>
              Failed
            </Hint>
          ) : null}
          {hook.replacedBy === undefined ? null : (
            <Hint
              label={hook.replacedBy}
              render={<Badge variant="secondary" />}
            >
              Replaced
            </Hint>
          )}
          {hook.when === undefined ? null : (
            <Badge variant="secondary">{hook.when}</Badge>
          )}
        </>
      }
      actions={
        <>
          {onEdit === undefined ? null : (
            <IconButton label={`Edit ${hook.name}`} onClick={onEdit}>
              <PencilIcon />
            </IconButton>
          )}
          {onRemove === undefined ? null : (
            <IconButton danger label={`Delete ${hook.name}`} onClick={onRemove}>
              <Trash2Icon />
            </IconButton>
          )}
        </>
      }
      switchProps={{
        checked: hook.state === "on",
        disabled: hook.problem !== undefined,
        onChange: onSwitch,
        label: `${hook.name} on`,
      }}
    >
      {hook.problem === undefined ? null : (
        <p className="text-xs text-destructive">{hook.problem}</p>
      )}
      <HookFile hook={hook} />
      {open && hook.event !== undefined ? (
        <Try hook={hook} event={hook.event} onTried={onTried} />
      ) : null}
      {hook.runs.length === 0 ? null : (
        <ul aria-label="Last runs" className="flex flex-col gap-1 text-xs">
          {hook.runs.map((run) => (
            <RunLine key={run.id} run={run} />
          ))}
        </ul>
      )}
    </ListRow>
  );
}

function RunLine({ run }: { run: HookRun }) {
  return (
    <li className="flex min-w-0 items-baseline gap-2">
      <span className="w-16 shrink-0 text-muted-foreground tabular-nums">
        {agoPhrase(run.at, Date.now())}
      </span>
      <span
        className={
          run.effect === "failed"
            ? "shrink-0 text-destructive"
            : "shrink-0 text-foreground/80"
        }
      >
        {run.tried === true
          ? `Tried: ${EFFECTS[run.effect].toLowerCase()}`
          : EFFECTS[run.effect]}
      </span>
      <Hint
        label={run.text}
        whenCut
        render={<span className="min-w-0 truncate text-muted-foreground" />}
      >
        {run.text}
      </Hint>
    </li>
  );
}

/** Runs the hook on something that happened before. Nothing it says is done. */
function Try({
  hook,
  event,
  onTried,
}: {
  hook: HookInfo;
  event: NonNullable<HookInfo["event"]>;
  onTried: () => void;
}) {
  const { value } = useFetched<{ samples: HookSample[] }>(
    `/api/hooks/samples?event=${event}`,
  );
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const samples = value?.samples ?? [];
  const sample = samples.find((item) => item.id === picked) ?? samples[0];
  if (sample === undefined) return null;
  return (
    <div className="flex items-center gap-1">
      <SettingSelect
        label="Try it on"
        value={sample.id}
        items={samples.map((item) => ({ value: item.id, label: item.label }))}
        onChange={setPicked}
      />
      <IconButton
        label="Try it on this"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await request("POST", "/api/hooks/try", {
            key: hook.key,
            input: sample.input,
          });
          setBusy(false);
          onTried();
        }}
      >
        <PlayIcon />
      </IconButton>
    </div>
  );
}
