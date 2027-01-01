// The chips at the right of a conversation's header: the agent it has become (its face, and in words beside it
// which tool or model of its file is missing) and one chip for each skill loaded so far. Icon-first: the words are in the
// tooltips and labels. The face opens a menu to be the conversation itself again. The design note is
// docs/develop/agents.md
import type { ActiveAgent } from "@workstation/protocol";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import { TriangleAlertIcon, UserRoundXIcon } from "lucide-react";
import { useState } from "react";
import { AgentFace } from "@/components/faces/AgentFace.tsx";
import { SkillIcon } from "@/components/icons.ts";

/** At most this many skill chips are drawn one by one; the rest share a count. */
const MAX_SKILL_CHIPS = 4;

/** What an agent lacks here, one line each, for its tooltip and label. */
function agentProblems(agent: ActiveAgent): string[] {
  if (agent.missing === true)
    return [
      `${agent.name} is not found or is switched off here; this conversation runs as itself.`,
    ];
  return [
    ...agent.toolProblems.map((tool) =>
      tool.problem === "off"
        ? `Tool ${tool.name} is switched off here.`
        : tool.name.startsWith("mcp__")
          ? `${plainName(tool.name)} is a service of Claude Code's: not connected there, or this conversation runs on pi.`
          : `Tool ${tool.name} is not a tool Workstation has; ignored.`,
    ),
    ...(agent.modelMissing === true
      ? [
          `Model ${agent.model ?? ""} is not available; the conversation's own model is used.`,
        ]
      : []),
  ];
}

/** A tool as a person knows it: `mcp__claude_ai_Gmail__search` is Gmail's search. */
const plainName = (tool: string): string =>
  tool
    .replace(/^mcp__(claude_ai_)?/, "")
    .replace("__", " ")
    .replaceAll("_", " ");

/** What is missing, in the few words that fit beside the face. */
function without(agent: ActiveAgent): string | undefined {
  if (agent.missing === true) return "Not found";
  const names = [
    ...agent.toolProblems.map(({ name }) => plainName(name)),
    ...(agent.modelMissing === true ? [agent.model ?? "its model"] : []),
  ];
  const [first, ...rest] = names;
  if (first === undefined) return undefined;
  return `No ${first}${rest.length === 0 ? "" : ` +${rest.length}`}`;
}

export function AgentChips({
  agent,
  skills,
  onDrop,
}: {
  agent: ActiveAgent | undefined;
  /** The skills loaded so far, first use first, with what each does. */
  skills: readonly { name: string; description: string }[];
  /** Makes the conversation itself again. */
  onDrop: () => void;
}) {
  const shown = skills.slice(0, MAX_SKILL_CHIPS);
  const rest = skills.slice(MAX_SKILL_CHIPS);
  if (agent === undefined && skills.length === 0) return null;
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      {shown.map((skill) => (
        <Hint
          key={skill.name}
          label={
            <>
              <p className="font-medium">{skill.name}</p>
              {skill.description === "" ? null : (
                <p className="opacity-80">{skill.description}</p>
              )}
            </>
          }
          side="bottom"
          render={
            <span
              role="img"
              aria-label={`Skill ${skill.name}`}
              className={SKILL_CHIP}
            />
          }
        >
          <SkillIcon className="size-3.5" />
        </Hint>
      ))}
      {rest.length === 0 ? null : (
        <Hint
          label={rest.map((skill) => <p key={skill.name}>{skill.name}</p>)}
          side="bottom"
          render={
            <span
              role="img"
              aria-label={`${rest.length} more skills: ${rest.map((skill) => skill.name).join(", ")}`}
              className={cn(
                SKILL_CHIP,
                "w-auto px-1.5 text-[11px] tabular-nums",
              )}
            />
          }
        >
          +{rest.length}
        </Hint>
      )}
      {agent === undefined ? null : <AgentChip agent={agent} onDrop={onDrop} />}
    </div>
  );
}

const SKILL_CHIP =
  "inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted text-foreground";

function AgentChip({
  agent,
  onDrop,
}: {
  agent: ActiveAgent;
  onDrop: () => void;
}) {
  const problems = agentProblems(agent);
  const missing = agent.missing === true;
  const lacks = without(agent);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <Hint
        disabled={menuOpen}
        label={
          <>
            <p className="font-medium">{agent.name}</p>
            {agent.description === "" ? null : (
              <p className="opacity-80">{agent.description}</p>
            )}
            {problems.map((problem) => (
              <p key={problem} className="mt-1">
                {problem}
              </p>
            ))}
          </>
        }
        side="bottom"
        render={
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={[`Agent ${agent.name}`, ...problems].join(". ")}
                className="flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-full px-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          />
        }
      >
        <AgentFace
          agent={agent}
          className={cn("size-5", missing && "opacity-40 grayscale")}
        />
        {lacks === undefined ? null : (
          <span className="flex min-w-0 items-center gap-1 pr-1 text-xs text-warning">
            <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="max-w-40 truncate">{lacks}</span>
          </span>
        )}
      </Hint>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onClick={onDrop}>
          <UserRoundXIcon />
          Be yourself again
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
