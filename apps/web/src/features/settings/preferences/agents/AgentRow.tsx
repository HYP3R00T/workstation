// One agent: its marks, switch and actions, opening to its file.

import type {
  AgentState,
  ProviderState,
  Schedule,
} from "@workstation/protocol";
import {
  Badge,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  Hint,
  IconButton,
  ListRow,
  SettingsRow,
} from "@workstation/ui";
import {
  ClockIcon,
  CopyPlusIcon,
  PencilIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react";
import type { ReactNode } from "react";
import { AgentFace } from "@/components/faces/AgentFace.tsx";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { ModelSelect } from "@/features/agent/models/ModelSelect.tsx";
import { whenText } from "@/features/conversation/schedules/form.ts";
import { useOnClaudeCode } from "@/state/settings/mode.ts";

export function AgentRow({
  agent,
  providers,
  onModel,
  onEdit,
  onCopy,
  onRemove,
  onToggle,
  onAthena,
  scheduled,
  schedule,
}: {
  agent: AgentState;
  providers: ProviderState | undefined;
  onModel: (model: string | null) => void;
  onEdit: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onToggle: (value: boolean) => void;
  /** Opens Athena's own page, from her profile. */
  onAthena?: () => void;
  /** The schedule that starts it, when it has one that is on. */
  scheduled?: Schedule | undefined;
  /** Where its schedule is set. */
  schedule?: ReactNode;
}) {
  // Claude Code lists every agent, whatever a file says.
  const onClaudeCode = useOnClaudeCode();
  const own = agent.scope === "builtin";
  const usable = agent.status === "ok";
  const mine = agent.editable && agent.scope === "user";
  return (
    <ListRow
      icon={<AgentFace agent={agent} className="size-5" />}
      title={agent.name}
      hint={agent.description}
      label={`${agent.name} details`}
      muted={!usable}
      status={
        <>
          {scheduled === undefined ? null : (
            <Hint
              label={`Starts by itself: ${whenText(scheduled.when)}`}
              render={<Badge variant="secondary" />}
            >
              <ClockIcon />
              Scheduled
            </Hint>
          )}
          {agent.scope === "studio" ? (
            <Badge variant="secondary">{agent.label}</Badge>
          ) : null}
          {agent.mode === "ask" ? (
            <Hint
              label="Always runs as a subagent"
              render={<Badge variant="secondary" />}
            >
              Ask
            </Hint>
          ) : null}
          {agent.role === "coordinator" ? (
            <Badge variant="secondary">Lead</Badge>
          ) : null}
          {usable ? null : (
            <Hint
              label={
                agent.status === "problem"
                  ? agent.problem
                  : `Replaced by ${agent.shadowedBy}`
              }
              render={
                <Badge
                  variant={
                    agent.status === "problem" ? "destructive" : "secondary"
                  }
                />
              }
            >
              {agent.status === "problem"
                ? "Problem"
                : own
                  ? "Replaced by yours"
                  : "Replaced"}
            </Hint>
          )}
        </>
      }
      actions={
        mine ? (
          <>
            <IconButton label={`Edit ${agent.name}`} onClick={onEdit}>
              <PencilIcon />
            </IconButton>
            <IconButton
              danger
              label={`Delete ${agent.name}`}
              onClick={onRemove}
            >
              <Trash2Icon />
            </IconButton>
          </>
        ) : (
          <>
            {onAthena === undefined ? null : (
              <IconButton
                label="Athena's name, face and your instructions for her"
                onClick={onAthena}
              >
                <SquareArrowOutUpRightIcon />
              </IconButton>
            )}
            <IconButton
              label={
                own
                  ? `Copy ${agent.name} to your agents to change it`
                  : `Copy ${agent.name} to your agents`
              }
              onClick={onCopy}
            >
              <CopyPlusIcon />
            </IconButton>
          </>
        )
      }
      {...(own || agent.plugin !== undefined
        ? {}
        : {
            switchProps: {
              checked: agent.enabled && usable,
              disabled: !usable,
              onChange: onToggle,
              label: `${agent.name} in new conversations`,
            },
          })}
    >
      <PlaceLine path={agent.path} />
      <p className="text-xs text-foreground/80">{agent.description}</p>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <dt>Model</dt>
        <dd>{agent.model ?? "Same as the conversation"}</dd>
        <dt>Tools</dt>
        <dd>
          {agent.tools?.join(", ") ??
            (own ? "Whatever is switched on" : "All the caller has")}
        </dd>
        {agent.own === undefined ? null : (
          <>
            <dt>Only its own</dt>
            <dd>{agent.own.join(", ")}</dd>
          </>
        )}
        {agent.disallowedTools === undefined ? null : (
          <>
            <dt>Never has</dt>
            <dd>{agent.disallowedTools.join(", ")}</dd>
          </>
        )}
        {agent.on === undefined ? null : (
          <>
            <dt>On by default</dt>
            <dd>{agent.on.join(", ")}</dd>
          </>
        )}
        {onClaudeCode || agent.agents === undefined ? null : (
          <>
            <dt>Lists agents</dt>
            <dd>{agent.agents.join(", ")}</dd>
          </>
        )}
        {own ? null : (
          <>
            <dt>Mode</dt>
            <dd>
              {agent.mode === "ask"
                ? "Ask: #name runs it as a subagent"
                : "Be: #name makes the conversation this agent"}
            </dd>
          </>
        )}
        {agent.tone === undefined ? null : (
          <>
            <dt>Tone</dt>
            <dd>{agent.tone}</dd>
          </>
        )}
        {agent.skills === undefined ? null : (
          <>
            <dt>Skills</dt>
            <dd>{agent.skills.join(", ")}</dd>
          </>
        )}
      </dl>
      {schedule}
      {mine ? (
        <div className="flex flex-col gap-1">
          <SettingsRow
            label="Model"
            info="Only models in your picker, from providers you're signed in to. Empty: the same as the conversation."
          >
            <ModelSelect
              label={`${agent.name} model`}
              state={providers}
              value={agent.model ?? ""}
              none="Same as the conversation"
              onChange={onModel}
            />
          </SettingsRow>
        </div>
      ) : null}
      <CodeBlock size="sm" aria-label={`${agent.name} instructions`}>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={agent.instructions}
            aria-label={`Copy ${agent.name} instructions`}
          />
        </CodeBlockActions>
        <CodeBlockContent wrap className="max-h-80 text-xs">
          {agent.instructions}
        </CodeBlockContent>
      </CodeBlock>
    </ListRow>
  );
}
