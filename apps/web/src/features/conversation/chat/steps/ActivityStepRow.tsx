// One step in the Activity panel (ActivityPanel.tsx): its line, and under it all that was kept of it.
import { CodeBlock, CodeBlockContent, cn, Spinner } from "@workstation/ui";
import {
  AlertTriangleIcon,
  BotIcon,
  BrainIcon,
  CheckIcon,
  ChevronRightIcon,
  FileIcon,
  GlobeIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
  SquareTerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useContext } from "react";
import { studioCard, useStudios } from "@/features/apps/studios/runtime.ts";
import { More } from "@/features/conversation/chat/transcript/transcript-parts.tsx";
import { DelegateCard } from "@/features/conversation/chat/workers/DelegateCard.tsx";
import { fieldOf } from "@/features/conversation/chat/workers/delegate-args.ts";
import { OpenHandoff } from "@/features/conversation/chat/workers/open-handoff.ts";
import { ActivityMessage } from "./ActivityMessage.tsx";
import { AdminCard, isAdminStep } from "./AdminCard.tsx";
import type { ActivityStep } from "./activity.ts";
import { StudioToolCard } from "./StudioToolCard.tsx";
import { answerIn, type StepKind } from "./step-words.ts";
import { isHandoff, pretty, type ToolStep } from "./ToolSteps.tsx";
import { workTime } from "./work-groups.ts";

export const KINDS: Record<StepKind, { label: string; Icon: LucideIcon }> = {
  thinking: { label: "Thinking", Icon: BrainIcon },
  command: { label: "Commands", Icon: SquareTerminalIcon },
  file: { label: "Files", Icon: FileIcon },
  web: { label: "Web", Icon: GlobeIcon },
  helper: { label: "Helpers", Icon: BotIcon },
  question: { label: "Questions", Icon: MessageCircleQuestionIcon },
  tool: { label: "Other tools", Icon: WrenchIcon },
  message: { label: "Messages", Icon: MessageSquareIcon },
  error: { label: "Errors", Icon: AlertTriangleIcon },
};

export function StepRow({
  step,
  open,
  onTurn,
  loadFull,
}: {
  step: ActivityStep;
  open: boolean;
  onTurn: (open: boolean) => void;
  loadFull: (id: number) => Promise<void>;
}) {
  const openWork = useContext(OpenHandoff);
  if (step.message?.from !== undefined)
    return (
      <div className="py-1 pl-8">
        <ActivityMessage text={step.message.text.text} from={step.message.from}>
          <More
            text={step.message.text}
            onMore={() => step.itemId !== undefined && loadFull(step.itemId)}
          />
        </ActivityMessage>
      </div>
    );
  const { Icon } = KINDS[step.kind];
  const output = step.call?.result?.output.text;
  const answer =
    step.kind === "question" && output !== undefined
      ? answerIn(output)
      : undefined;
  const why = step.failed ? whyIn(step.kind, output) : undefined;
  // Work that was handed over is read where it is done; why it could not start is read here.
  const work =
    openWork === undefined ||
    step.failed ||
    step.call === undefined ||
    isAdminStep(step.call) ||
    !isHandoff(step.call)
      ? undefined
      : { open: openWork, call: step.call };
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={work === undefined ? open : undefined}
        onClick={() =>
          work === undefined ? onTurn(!open) : work.open(work.call)
        }
        className={cn(
          "flex w-full items-start gap-2 rounded-md py-1 pr-2 pl-8 text-left text-xs leading-5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          (open || step.running) && "text-foreground",
        )}
      >
        <span className="flex h-5 shrink-0 items-center">
          <Icon
            role="img"
            aria-label={KINDS[step.kind].label}
            className="size-3.5"
          />
        </span>
        <span className="min-w-0 flex-1 break-words">
          <span className={cn(step.kind === "thinking" && "italic")}>
            {step.title}
          </span>
          {answer === undefined ? null : (
            <span className="ml-1.5 text-success">{answer}</span>
          )}
          {why === undefined || open ? null : (
            <span className="block truncate text-warning">{why}</span>
          )}
        </span>
        <span className="flex h-5 shrink-0 items-center gap-1.5 tabular-nums">
          {step.running || step.ms === undefined || step.ms < 1000
            ? null
            : workTime(step.ms)}
          {step.running ? (
            <Spinner className="size-3.5" />
          ) : step.failed ? (
            <AlertTriangleIcon
              role="img"
              aria-label="Failed"
              className="size-3.5 text-warning"
            />
          ) : step.call?.result === undefined ? null : (
            <CheckIcon className="size-3.5 opacity-60" />
          )}
          {work === undefined ? null : (
            <ChevronRightIcon
              role="img"
              aria-label="Show its work"
              className="size-3.5"
            />
          )}
        </span>
      </button>
      {open && work === undefined ? (
        <div className="flex min-w-0 flex-col gap-1.5 pt-1 pr-2 pb-2 pl-14">
          <Details step={step} loadFull={loadFull} />
        </div>
      ) : null}
    </div>
  );
}

/** The line of an output that says what went wrong: a command ends with it, anything else begins with it. */
function whyIn(kind: StepKind, output = ""): string | undefined {
  const lines = output.split("\n").filter((line) => line.trim() !== "");
  return kind === "command" ? lines.at(-1) : lines[0];
}

/** All that was kept of a step. */
function Details({
  step,
  loadFull,
}: {
  step: ActivityStep;
  loadFull: (id: number) => Promise<void>;
}) {
  const { loaded } = useStudios();
  const load = (id: number | undefined) => () => {
    if (id !== undefined) void loadFull(id);
  };
  if (step.error !== undefined) return <Box failed>{step.error.text}</Box>;
  if (step.text !== undefined)
    return (
      <div className="text-xs leading-5 whitespace-pre-wrap text-muted-foreground">
        {step.text.text}
        <More text={step.text} onMore={load(step.itemId)} />
      </div>
    );
  const { call } = step;
  if (call === undefined) return null;
  const raw = (
    <>
      <Input call={call} />
      {call.arguments === undefined ? null : (
        <More text={call.arguments} onMore={load(step.itemId)} />
      )}
      {call.result === undefined || call.result.output.text === "" ? null : (
        <Box failed={step.failed}>{call.result.output.text}</Box>
      )}
      {call.result === undefined || step.resultId === undefined ? null : (
        <More text={call.result.output} onMore={load(step.resultId)} />
      )}
      {call.result?.diagnostics?.map(({ severity, message }) => (
        <p
          key={`${severity}:${message}`}
          className={cn(
            "text-xs",
            severity === "error" ? "text-warning" : "text-muted-foreground",
          )}
        >
          {message}
        </p>
      ))}
    </>
  );
  if (isHandoff(call))
    return (
      <>
        {isAdminStep(call) ? (
          <AdminCard step={call} />
        ) : (
          <DelegateCard step={call} />
        )}
        {step.failed ? raw : null}
      </>
    );
  if (studioCard(call.name, loaded) !== undefined && !step.failed)
    return <StudioToolCard step={call} fallback={raw} />;
  return raw;
}

/** What a call was given: a command as it was typed, anything else as data. */
function Input({ call }: { call: ToolStep }) {
  const given = call.arguments?.text;
  if (given === undefined || given === "" || given === "{}") return null;
  const command =
    call.name === "bash" || call.name === "run_there"
      ? fieldOf(given, "command")
      : undefined;
  return <Box>{command ?? pretty(given)}</Box>;
}

function Box({
  children,
  failed = false,
}: {
  children: ReactNode;
  failed?: boolean;
}) {
  return (
    <CodeBlock size="sm" className={cn(failed && "ring-1 ring-warning/50")}>
      <CodeBlockContent wrap className="max-h-80 text-xs">
        {children}
      </CodeBlockContent>
    </CodeBlock>
  );
}
