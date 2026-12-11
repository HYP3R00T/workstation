// Choosing folders, or with `files` files too, on Core's computer: browse from the home folder or type a path, show
// hidden ones when wanted, or open the computer's own picker when Core runs on a desktop.
import type {
  FolderListing,
  PickedPaths,
  PickerInfo,
} from "@workstation/protocol";
import {
  AppWindowIcon,
  ArrowUpIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  FolderIcon,
  HouseIcon,
} from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { Toggle } from "@/components/ui/toggle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { cn } from "@/lib/utils.ts";

async function list(
  path: string | undefined,
  files: boolean,
  hidden: boolean,
): Promise<FolderListing | { error: string }> {
  const query = new URLSearchParams();
  if (path !== undefined) query.set("path", path);
  if (files) query.set("files", "1");
  if (hidden) query.set("hidden", "1");
  const response = await fetch(`/api/folders?${query}`).catch(() => undefined);
  if (response === undefined) return { error: "Core is not answering." };
  const body = (await response.json().catch(() => ({}))) as FolderListing & {
    error?: string;
  };
  return response.ok
    ? body
    : { error: body.error ?? `Core answered ${response.status}.` };
}

/** Whether Core can open the computer's own picker; asked once. */
let pickerAvailable: Promise<boolean> | undefined;
function usePickerAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    pickerAvailable ??= fetch("/api/picker")
      .then((response) => response.json() as Promise<PickerInfo>)
      .then((info) => info.available)
      .catch(() => false);
    void pickerAvailable.then(setAvailable);
  }, []);
  return available;
}

/** A small icon button with a tooltip. */
function IconButton({
  label,
  ...props
}: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...props}
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function FolderPicker({
  open,
  start,
  files = false,
  onChoose,
  onClose,
}: {
  open: boolean;
  /** Lists files too, to pick several, beside the folder in view. */
  files?: boolean;
  /** Where to start; the home folder when undefined. */
  start?: string | undefined;
  onChoose: (paths: string[]) => void;
  onClose: () => void;
}) {
  const [listing, setListing] = useState<FolderListing>();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [native, setNative] = useState(false);
  const canOpenNative = usePickerAvailable();
  const latest = useRef(0);

  const go = useCallback(
    async (path: string | undefined, showHidden = hidden) => {
      // Only the newest listing counts, so a slow answer cannot replace a later one.
      const ask = ++latest.current;
      setLoading(true);
      const result = await list(path, files, showHidden);
      if (ask !== latest.current) return;
      setLoading(false);
      if ("error" in result) return setProblem(result.error);
      setProblem(undefined);
      setListing(result);
      setTyped(result.path);
    },
    [files, hidden],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: opening starts afresh; later changes of `go` must not.
  useEffect(() => {
    if (!open) return;
    setChosen([]);
    void go(start);
  }, [open, start]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void go(typed);
  };

  const toggle = (path: string) =>
    setChosen((current) =>
      current.includes(path)
        ? current.filter((item) => item !== path)
        : [...current, path],
    );

  const openNative = async () => {
    setNative(true);
    const response = await fetch("/api/picker", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: files ? "files" : "folder",
        ...(listing === undefined ? {} : { start: listing.path }),
      }),
    }).catch(() => undefined);
    setNative(false);
    if (response === undefined) return setProblem("Core is not answering.");
    const body = (await response.json().catch(() => ({}))) as PickedPaths & {
      error?: string;
    };
    if (!response.ok)
      return setProblem(body.error ?? `Core answered ${response.status}.`);
    if (body.paths.length > 0) onChoose(body.paths);
  };

  const empty =
    listing?.folders.length === 0 && (listing.files?.length ?? 0) === 0;
  const row = "w-full min-w-0 justify-start gap-2 font-normal";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="grid-cols-1 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {files ? "Add files and folders" : "Choose a folder"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-w-0 items-center gap-1">
          <IconButton
            label="Home folder"
            onClick={() => void go(listing?.home)}
          >
            <HouseIcon />
          </IconButton>
          <IconButton
            label="Up one folder"
            disabled={listing?.parent === undefined}
            onClick={() => void go(listing?.parent)}
          >
            <ArrowUpIcon />
          </IconButton>
          <Input
            aria-label="Folder path"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <Tooltip>
            <TooltipTrigger
              render={
                <Toggle
                  size="sm"
                  aria-label="Show hidden"
                  pressed={hidden}
                  onPressedChange={(next) => {
                    setHidden(next);
                    void go(typed === "" ? listing?.path : typed, next);
                  }}
                />
              }
            >
              {hidden ? <EyeIcon /> : <EyeOffIcon />}
            </TooltipTrigger>
            <TooltipContent>
              {hidden ? "Hide hidden" : "Show hidden"}
            </TooltipContent>
          </Tooltip>
        </form>
        {problem === undefined ? null : (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        <ScrollArea className="h-80 min-w-0 rounded-lg bg-muted/40">
          {loading && listing === undefined ? (
            <div className="grid h-80 place-items-center">
              <Spinner />
            </div>
          ) : empty ? (
            <p className="p-3 text-sm text-muted-foreground">Empty</p>
          ) : (
            <ul className="grid p-1">
              {listing?.folders.map((folder) => (
                <li key={folder.path} className="min-w-0">
                  <Button
                    variant="ghost"
                    className={row}
                    onClick={() => void go(folder.path)}
                  >
                    <FolderIcon className="text-muted-foreground" />
                    <span className="truncate">{folder.name}</span>
                  </Button>
                </li>
              ))}
              {listing?.files?.map((file) => {
                const picked = chosen.includes(file.path);
                return (
                  <li key={file.path} className="min-w-0">
                    <Button
                      variant="ghost"
                      aria-pressed={picked}
                      className={cn(row, picked && "bg-accent")}
                      onClick={() => toggle(file.path)}
                    >
                      <FileIcon className="text-muted-foreground" />
                      <span className="truncate">{file.name}</span>
                      {picked ? <CheckIcon className="ml-auto" /> : null}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
        <DialogFooter className="items-center sm:justify-between">
          {canOpenNative ? (
            <Button
              variant="ghost"
              disabled={native}
              onClick={() => void openNative()}
            >
              {native ? <Spinner /> : <AppWindowIcon />}
              System picker
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            {chosen.length > 0 ? (
              <Button onClick={() => onChoose(chosen)}>
                Add {chosen.length === 1 ? "1 file" : `${chosen.length} files`}
              </Button>
            ) : (
              <Button
                disabled={listing === undefined || loading}
                onClick={() =>
                  listing !== undefined && onChoose([listing.path])
                }
              >
                {files ? "Add this folder" : "Choose this folder"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
