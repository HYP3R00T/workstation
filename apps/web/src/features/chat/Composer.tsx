// The message box: grows with the text, sends with Enter (or Ctrl+Enter, by preference), and turns a leading "/"
// into a list of commands to pick with the arrow keys. While the agent answers, Stop ends the answer.

import { ArrowUpIcon, SlashIcon, SquareIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useCommands } from "@/commands/CommandProvider.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group.tsx";
import { Kbd } from "@/components/ui/kbd.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";

/** The slash command a draft names, such as "/model", when the draft is only that. */
function slashName(draft: string): string | undefined {
  const text = draft.trim();
  return /^\/[\w-]*$/.test(text) ? text : undefined;
}

const MAX_HEIGHT = 240;

export function Composer({
  busy,
  onSend,
  onStop,
  controls,
}: {
  busy: boolean;
  /** Choices for the next message, under the box: the model, the thinking level, later attachments and modes. */
  controls?: ReactNode;
  onSend: (text: string) => void;
  onStop: () => Promise<string | undefined>;
}) {
  const [draft, setDraft] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);
  const { registry, run, applies, platform } = useCommands();
  const sendOnEnter = usePreferences().value("chat.sendOnEnter") !== false;
  const mod = platform === "mac" ? "⌘" : "Ctrl";

  const typed = slashName(draft);
  const suggestions =
    typed === undefined
      ? []
      : registry
          .all()
          .flatMap((command) =>
            (command.slash ?? [])
              .filter((name) => name.startsWith(typed.toLowerCase()))
              .map((name) => ({ name, command })),
          )
          .filter(({ command }) => applies(command))
          .sort((a, b) => a.name.localeCompare(b.name));
  const chosen = suggestions[Math.min(highlight, suggestions.length - 1)];

  // Grow with the text up to a limit, then scroll.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the text changes.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [draft]);

  const runSlash = (name: string) => {
    const command = registry.bySlash(name);
    if (command === undefined) return false;
    setDraft("");
    return run(command.id);
  };
  const submit = () => {
    const text = draft.trim();
    if (text === "") return;
    // A slash name runs its command; anything else is a message.
    if (typed !== undefined && chosen !== undefined) {
      runSlash(typed === chosen.name ? typed : chosen.name);
      return;
    }
    onSend(text);
    setDraft("");
  };
  const stop = async () => {
    setProblem(await onStop());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlight(
          (current) =>
            (current + step + suggestions.length) % suggestions.length,
        );
        return;
      }
      if (event.key === "Tab" && chosen !== undefined) {
        event.preventDefault();
        setDraft(chosen.name);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDraft("");
        return;
      }
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const modifier = event.metaKey || event.ctrlKey;
    if (sendOnEnter ? !event.shiftKey && !modifier : modifier) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="shrink-0 px-4 pb-4">
      <form
        className="relative mx-auto max-w-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {suggestions.length > 0 ? (
          <div
            role="listbox"
            aria-label="Slash commands"
            className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
          >
            {suggestions.map(({ name, command }, index) => (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={chosen?.name === name}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => runSlash(name)}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left aria-selected:bg-accent aria-selected:text-accent-foreground"
              >
                <span className="font-mono text-[13px]">{name}</span>
                <span className="truncate text-muted-foreground">
                  {command.title}
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <InputGroup className="rounded-2xl bg-background shadow-sm dark:bg-background">
          <InputGroupTextarea
            ref={box}
            data-focus="chatInput"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setHighlight(0);
            }}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder="Message the agent"
            aria-label="Message"
            className="max-h-60 min-h-0 px-4 pt-3 pb-1 text-[15px] leading-relaxed md:text-[15px]"
          />
          <InputGroupAddon
            align="block-end"
            className="cursor-default gap-1 px-2.5 pb-2.5 font-normal"
          >
            {controls}
            <div className="flex-1" />
            <span className="hidden items-center gap-1.5 pr-1 text-xs text-muted-foreground lg:flex">
              <SlashIcon className="size-3" />
              for commands
              <span className="hidden sm:inline">
                {" · "}
                {sendOnEnter ? (
                  <>
                    <Kbd>Enter</Kbd> to send, <Kbd>Shift+Enter</Kbd> for a line
                  </>
                ) : (
                  <>
                    <Kbd>{mod}+Enter</Kbd> to send
                  </>
                )}
              </span>
            </span>
            {problem !== undefined ? (
              <span role="alert" className="text-xs text-destructive">
                {problem}
              </span>
            ) : null}
            {busy ? (
              <InputGroupButton
                variant="secondary"
                size="sm"
                onClick={() => void stop()}
                className="h-7 rounded-full px-2.5"
              >
                <SquareIcon className="fill-current" />
                Stop
              </InputGroupButton>
            ) : null}
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-xs"
              aria-label="Send"
              disabled={draft.trim() === ""}
              className="size-7 rounded-full"
            >
              <ArrowUpIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  );
}
