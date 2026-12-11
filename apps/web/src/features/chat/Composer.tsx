// The message box: grows with the text, sends with Enter (or Ctrl+Enter, by preference), and turns a leading "/"
// into a list of commands to pick with the arrow keys. Under it, "+" adds files, folders and commands on the left; the
// model on the right, beside the main button. The box stays typeable while the agent works. The main button follows
// `composerAction`: Send; Stop while the agent works and the box is empty; Steer (the default) or Queue once something
// is typed, with Stop kept beside it and Alt+Enter doing the other; Continue after a stopped or failed answer. Images
// come in from "+", a paste or a drop, and show above the text until sent.
import type { ImageAttachment } from "@workstation/protocol";
import {
  ArrowUpIcon,
  CornerDownRightIcon,
  ImageIcon,
  ListPlusIcon,
  PaperclipIcon,
  PlayIcon,
  PlusIcon,
  SlashIcon,
  SquareIcon,
  XIcon,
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
import { Kbd } from "@/components/ui/kbd.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { FolderPicker } from "@/features/conversations/FolderPicker.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { cn } from "@/lib/utils.ts";
import { composerAction, type WhenBusy } from "./composer-state.ts";

/** The slash command a draft names, such as "/model", when the draft is only that. */
function slashName(draft: string): string | undefined {
  const text = draft.trim();
  return /^\/[\w:.-]*$/.test(text) ? text : undefined;
}

const MAX_HEIGHT = 240;
const IMAGE_TYPES = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
]);
const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

type Attached = ImageAttachment & { url: string };

function readImage(file: File): Promise<Attached> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({
        mimeType: file.type as ImageAttachment["mimeType"],
        data: url.slice(url.indexOf(",") + 1),
        url,
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function Composer({
  busy,
  onSend,
  onStop,
  onContinue,
  controls,
  placeholder = "Message the agent",
  images: allowImages = false,
}: {
  busy: boolean;
  /** Images can be attached: from "+", a paste or a drop. */
  images?: boolean;
  /** Choices for the next message, at the right under the box: the model and its thinking level. */
  controls?: ReactNode;
  placeholder?: string;
  /** `steer` joins the work under way; without a mode, a message sent while busy waits for the answer. */
  onSend: (
    text: string,
    mode?: "steer",
    images?: readonly ImageAttachment[],
  ) => void;
  onStop: () => Promise<string | undefined>;
  /** Given when the last answer stopped or failed and can go on: the empty box's main button continues it. */
  onContinue?: () => void;
}) {
  const [whenBusy, setWhenBusy] = useState<WhenBusy>("steer");
  const [draft, setDraft] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [problem, setProblem] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [attached, setAttached] = useState<Attached[]>([]);
  const imageInput = useRef<HTMLInputElement>(null);
  /** Adds the image files among `files`; says why when one cannot be added. */
  const attach = async (files: Iterable<File>) => {
    const chosen = [...files].filter((file) => IMAGE_TYPES.has(file.type));
    if (chosen.length === 0) return false;
    if (chosen.some((file) => file.size > MAX_IMAGE_BYTES)) {
      setProblem("Images must be under 15 MB.");
      return true;
    }
    const read = await Promise.all(chosen.map(readImage)).catch(() => []);
    setAttached((current) => [...current, ...read].slice(0, MAX_IMAGES));
    if (attached.length + read.length > MAX_IMAGES)
      setProblem(`At most ${MAX_IMAGES} images.`);
    setTimeout(() => box.current?.focus(), 0);
    return true;
  };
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
  const action = composerAction({
    busy,
    hasDraft: draft.trim() !== "" || attached.length > 0,
    canContinue: onContinue !== undefined,
    whenBusy,
  });
  const submit = (how: "send" | "steer" | "queue" = "send") => {
    const text = draft.trim();
    if (text === "" && attached.length === 0) return;
    // A slash name runs its command; anything else is a message.
    if (typed !== undefined && chosen !== undefined) {
      runSlash(typed === chosen.name ? typed : chosen.name);
      return;
    }
    const images = attached.map(({ mimeType, data }) => ({ mimeType, data }));
    const withImages = images.length === 0 ? undefined : images;
    if (how === "steer" && busy) onSend(text, "steer", withImages);
    else onSend(text, undefined, withImages);
    setDraft("");
    setAttached([]);
    setProblem(undefined);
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
    if (event.altKey && action.alternate !== "none") {
      event.preventDefault();
      submit(action.alternate);
      return;
    }
    const modifier = event.metaKey || event.ctrlKey;
    if (sendOnEnter ? !event.shiftKey && !modifier : modifier) {
      event.preventDefault();
      if (action.enter !== "none") submit(action.enter);
    }
  };

  return (
    <div className="shrink-0 px-4 pb-4">
      <form
        className="relative mx-auto max-w-3xl"
        onSubmit={(event) => {
          event.preventDefault();
          if (action.enter !== "none") submit(action.enter);
        }}
        onDragOver={(event) => {
          if (allowImages && event.dataTransfer.types.includes("Files"))
            event.preventDefault();
        }}
        onDrop={(event) => {
          if (!allowImages || event.dataTransfer.files.length === 0) return;
          event.preventDefault();
          void attach(event.dataTransfer.files);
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
          {attached.length > 0 ? (
            <InputGroupAddon
              align="block-start"
              className="flex-wrap gap-2 px-3 pt-3"
            >
              {attached.map((image, index) => (
                <span key={image.url} className="group relative">
                  <img
                    src={image.url}
                    alt={`Attachment ${index + 1}`}
                    className="size-14 rounded-lg object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove image ${index + 1}`}
                    onClick={() =>
                      setAttached((current) =>
                        current.filter((_, at) => at !== index),
                      )
                    }
                    className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
            </InputGroupAddon>
          ) : null}
          <InputGroupTextarea
            ref={box}
            data-focus="chatInput"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setHighlight(0);
            }}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              if (!allowImages || event.clipboardData.files.length === 0)
                return;
              const files = [...event.clipboardData.files];
              if (files.some((file) => IMAGE_TYPES.has(file.type))) {
                event.preventDefault();
                void attach(files);
              }
            }}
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
                  {allowImages ? (
                    <DropdownMenuItem
                      onClick={() => imageInput.current?.click()}
                    >
                      <ImageIcon />
                      Images
                    </DropdownMenuItem>
                  ) : null}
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
            {busy ? (
              <fieldset
                aria-label="A message sent while the agent works"
                className="m-0 flex rounded-full border-0 bg-muted p-0.5"
              >
                <BoxButton
                  label="Steer: join the work now"
                  shortcut={whenBusy === "steer" ? "Enter" : "Alt+Enter"}
                  pressed={whenBusy === "steer"}
                  onClick={() => setWhenBusy("steer")}
                >
                  <CornerDownRightIcon />
                </BoxButton>
                <BoxButton
                  label="Queue: send after the answer"
                  shortcut={whenBusy === "queue" ? "Enter" : "Alt+Enter"}
                  pressed={whenBusy === "queue"}
                  onClick={() => setWhenBusy("queue")}
                >
                  <ListPlusIcon />
                </BoxButton>
              </fieldset>
            ) : null}
            {action.stopBeside || action.primary === "stop" ? (
              <BoxButton
                label="Stop"
                shortcut="/stop"
                primary={action.primary === "stop"}
                onClick={() => void stop()}
              >
                <SquareIcon className="size-3 fill-current" />
              </BoxButton>
            ) : null}
            {action.primary === "continue" ? (
              <BoxButton
                label="Continue the stopped answer"
                shortcut="/continue"
                primary
                {...(onContinue === undefined ? {} : { onClick: onContinue })}
              >
                <PlayIcon className="size-3.5 fill-current" />
              </BoxButton>
            ) : null}
            {action.primary === "steer" || action.primary === "queue" ? (
              <BoxButton
                label={action.primary === "steer" ? "Steer" : "Queue"}
                shortcut="Enter"
                primary
                submit
              >
                {action.primary === "steer" ? (
                  <CornerDownRightIcon />
                ) : (
                  <ListPlusIcon />
                )}
              </BoxButton>
            ) : null}
            {action.primary === "send" ? (
              <BoxButton
                label="Send"
                shortcut="Enter"
                primary
                submit
                disabled={action.disabled}
              >
                <ArrowUpIcon />
              </BoxButton>
            ) : null}
          </InputGroupAddon>
        </InputGroup>
      </form>
      <input
        ref={imageInput}
        type="file"
        accept={[...IMAGE_TYPES].join(",")}
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files !== null) void attach(event.target.files);
          event.target.value = "";
        }}
      />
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

/** A round icon button in the message box, named by its tooltip (with its key) and its aria-label. */
function BoxButton({
  label,
  shortcut,
  primary = false,
  pressed,
  submit = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  primary?: boolean;
  /** A toggle's state. */
  pressed?: boolean;
  submit?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            type={submit ? "submit" : "button"}
            variant={primary ? "default" : "ghost"}
            size="icon-xs"
            aria-label={label}
            {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
            disabled={disabled}
            {...(onClick === undefined ? {} : { onClick })}
            className={cn(
              "size-7 rounded-full",
              pressed === true && "bg-background text-foreground shadow-sm",
              pressed === false && "text-muted-foreground",
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top" className="flex items-center gap-2">
        {label}
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
