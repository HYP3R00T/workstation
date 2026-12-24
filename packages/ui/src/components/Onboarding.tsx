// A first-run walk through a few questions, drawn from data: give it a list of steps and it shows one at a time, with
// a bar of progress marks, Back, Continue (Enter too) and Skip. A step's body is any element; a body that needs its
// answer checked or saved before moving on calls useOnboardingStep with whether it is ready and what to save. A step
// with `when: false` is left out, so a list can hold steps that only apply sometimes. The aside, beside the steps on
// a wide screen, is for a preview of what the answers change.
import { cn } from "cn";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../ui/button.tsx";
import { IconButton } from "./IconButton.tsx";
import { InfoTip } from "./InfoTip.tsx";

export type OnboardingStep = {
  /** Unique in the list; also the step's progress mark's name. */
  id: string;
  /** A few words for the outline of the walk, such as "Your folder". */
  label: string;
  title: ReactNode;
  /** One short line under the title. */
  line?: ReactNode;
  /** A longer explanation, behind an info button beside the title. */
  info?: ReactNode;
  /** Shows Skip on this step, which moves on without saving. */
  optional?: boolean;
  /** Left out of the walk when false. */
  when?: boolean;
  /** Takes the whole width, without the aside, for a body that needs room. */
  wide?: boolean;
  body: ReactNode;
};

/** What a step's body tells the walk: whether Continue is allowed, and what to do before moving on. */
type StepGate = {
  ready: boolean;
  /** Runs on Continue; returning false stays on the step (for example when saving failed). */
  save?: (() => unknown) | undefined;
  /** Takes the whole width for now, like a step's `wide`, such as while a body shows more options. */
  wide?: boolean | undefined;
};

const GateContext = createContext<((gate: StepGate) => void) | undefined>(
  undefined,
);

/** Called by a step's body: Continue waits until `ready`, then runs `save` before moving on. */
export function useOnboardingStep({ ready, save, wide }: StepGate): void {
  const set = useContext(GateContext);
  // The latest save, so a body may pass a new function every render without the walk hearing of it each time.
  const latest = useRef(save);
  latest.current = save;
  const saves = save !== undefined;
  useEffect(() => {
    set?.({
      ready,
      save: saves ? () => latest.current?.() : undefined,
      wide,
    });
  }, [set, ready, saves, wide]);
}

/** Where the walk is, for an aside that follows it. */
export type OnboardingWalk = {
  steps: readonly OnboardingStep[];
  /** The step shown, counted from 0. */
  at: number;
};

export function Onboarding({
  steps,
  onFinish,
  onSkipAll,
  aside,
  finishLabel = "Start",
  className,
}: {
  steps: readonly OnboardingStep[];
  /** After the last step's Continue. */
  onFinish: () => unknown;
  /** Skip on the first step: leaves the whole walk. Absent: no way out but through. */
  onSkipAll?: () => unknown;
  /** Beside the steps on a wide screen: an element, or one drawn from where the walk is. */
  aside?: ReactNode | ((walk: OnboardingWalk) => ReactNode);
  finishLabel?: string;
  className?: string;
}) {
  const shown = steps.filter((step) => step.when !== false);
  const [index, setIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [stored, setStored] = useState<{ id: string; gate: StepGate }>();
  const [busy, setBusy] = useState(false);
  const at = Math.min(index, shown.length - 1);
  const step = shown[at];
  const id = step?.id ?? "";
  // A step is open until its body says otherwise.
  const gate: StepGate =
    stored !== undefined && stored.id === id ? stored.gate : { ready: true };
  const setGate = useCallback(
    (next: StepGate) => setStored({ id, gate: next }),
    [id],
  );
  const last = at === shown.length - 1;
  const wide = step?.wide === true || gate.wide === true;
  const heading = useRef<HTMLHeadingElement>(null);

  // A new step takes the focus to its first field.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs per step
  useEffect(() => {
    const body = heading.current
      ?.closest("form")
      ?.querySelector("[data-onboarding-body]");
    // A field before a button: the button may be the info mark beside the field's label.
    const first =
      body?.querySelector<HTMLElement>("input") ??
      body?.querySelector<HTMLElement>("button");
    first?.focus();
  }, [id]);

  const go = (to: number) => {
    setIndex(to);
    setFurthest((value) => Math.max(value, to));
  };
  const next = async () => {
    if (!gate.ready || busy) return;
    setBusy(true);
    try {
      if ((await gate.save?.()) === false) return;
    } finally {
      setBusy(false);
    }
    if (last) await onFinish();
    else go(at + 1);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void next();
  };
  if (step === undefined) return null;

  return (
    <div className={cn("fixed inset-0 z-50 flex bg-background", className)}>
      {/* The steps' column widens over the aside, and back, rather than snapping. */}
      <form
        onSubmit={submit}
        aria-label="Getting started"
        className={cn(
          "flex min-h-0 w-full shrink-0 flex-col gap-8 overflow-y-auto px-10 py-10 transition-[width] duration-500 ease-in-out motion-reduce:transition-none",
          aside !== undefined && !wide && "lg:w-[32rem]",
        )}
      >
        <nav aria-label="Steps" className="flex gap-1.5">
          {shown.map((item, position) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Step ${position + 1}`}
              aria-current={position === at ? "step" : undefined}
              disabled={position > furthest || busy}
              onClick={() => setIndex(position)}
              className={cn(
                "h-1.5 rounded-full transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
                position === at
                  ? "w-8 bg-primary"
                  : position <= furthest
                    ? "w-4 bg-foreground/40 hover:bg-foreground/60"
                    : "w-4 bg-foreground/15",
              )}
            />
          ))}
        </nav>
        <div className="flex flex-col gap-2">
          <h1
            ref={heading}
            className="flex items-center gap-1.5 text-2xl font-semibold"
          >
            {step.title}
            {step.info === undefined ? null : (
              <InfoTip label="About this step">{step.info}</InfoTip>
            )}
          </h1>
          {step.line === undefined ? null : (
            <p className="text-sm text-muted-foreground">{step.line}</p>
          )}
        </div>
        <GateContext.Provider value={setGate}>
          <div
            key={id}
            data-onboarding-body
            className="flex min-h-0 flex-1 flex-col gap-6"
          >
            {step.body}
          </div>
        </GateContext.Provider>
        <div className="mt-auto flex items-center gap-2 pt-6">
          {at === 0 ? null : (
            <IconButton
              label="Back"
              disabled={busy}
              onClick={() => setIndex(at - 1)}
            >
              <ArrowLeftIcon />
            </IconButton>
          )}
          {at === 0 && onSkipAll !== undefined ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => void onSkipAll()}
            >
              Skip setup
            </Button>
          ) : null}
          <span className="flex-1" />
          {step.optional === true ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => (last ? void onFinish() : go(at + 1))}
            >
              Skip
            </Button>
          ) : null}
          <Button type="submit" disabled={!gate.ready || busy}>
            {last ? finishLabel : "Continue"}
            <ArrowRightIcon />
          </Button>
        </div>
      </form>
      {aside === undefined ? null : (
        <div
          aria-hidden={wide}
          className={cn(
            "relative hidden min-w-0 flex-1 overflow-hidden bg-sidebar transition-opacity duration-500 lg:block",
            wide && "opacity-0",
          )}
        >
          {typeof aside === "function" ? aside({ steps: shown, at }) : aside}
        </div>
      )}
    </div>
  );
}
