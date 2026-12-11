// The message box: grows with the text, sends with Enter (or Ctrl+Enter, by preference), and turns a leading "/"
// into a list of commands to pick with the arrow keys. Under it, "+" adds files, folders and commands on the left; the
// model on the right, beside Send. While the agent answers, Send turns into Stop until something is typed.
import {
  ArrowUpIcon,
  PaperclipIcon,
  PlusIcon,
  SlashIcon,
  SquareIcon,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useCommands } from "@/commands/CommandProvider.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { FolderPicker } from "@/features/conversations/FolderPicker.tsx";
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
  placeholder = "Message the agent",
}: {
  busy: boolean;
  /** Choices for the next message, at the right under the box: the model and its thinking level. */
  controls?: ReactNode;
  placeholder?: string;
  onSend: (text: string) => void;
  onStop: () => Promise<string | undefined>;
}) {
  const [draft, setDraft] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [picking, setPicking] = useState(false);
  /** Adds text at the end of the draft, on its own, and puts the cursor after it. */
  const insert = (text: string) => {
    setDraft((current) =>
      current === "" || /\s$/.test(current)
        ? `${current}${text} `
        : `${current} ${text} `,
    );
    setTimeout(() => box.current?.focus(), 0);
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const { registry, run, applies } = useCommands();
  const sendOnEnter = usePreferences().value("chat.sendOnEnter") !== false;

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
            placeholder={placeholder}
            aria-label="Message"
            className="max-h-60 min-h-0 px-4 pt-3 pb-1 text-[15px] leading-relaxed md:text-[15px]"
          />
          <InputGroupAddon
            align="block-end"
            className="cursor-default gap-1 px-2.5 pb-2.5 font-normal"
          >
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <InputGroupButton
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Add"
                    className="size-7 rounded-full"
                  />
                }
              >
                <PlusIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                className="min-w-52"
              >
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Add</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => setPicking(true)}>
                    <PaperclipIcon />
                    Files and folders
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setDraft("/");
                      setHighlight(0);
                      setTimeout(() => box.current?.focus(), 0);
                    }}
                  >
                    <SlashIcon />
                    Commands
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex-1" />
            {problem !== undefined ? (
              <span role="alert" className="text-xs text-destructive">
                {problem}
              </span>
            ) : null}
            {controls}
            {busy && draft.trim() === "" ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <InputGroupButton
                      variant="default"
                      size="icon-xs"
                      aria-label="Stop"
                      onClick={() => void stop()}
                      className="size-7 rounded-full"
                    />
                  }
                >
                  <SquareIcon className="size-3 fill-current" />
                </TooltipTrigger>
                <TooltipContent side="top">Stop answering</TooltipContent>
              </Tooltip>
            ) : (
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
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
      <FolderPicker
        open={picking}
        files
        onClose={() => setPicking(false)}
        onChoose={(paths) => {
          setPicking(false);
          insert(
            paths
              .map((path) => (/\s/.test(path) ? `"${path}"` : path))
              .join(" "),
          );
        }}
      />
    </div>
  );
}
