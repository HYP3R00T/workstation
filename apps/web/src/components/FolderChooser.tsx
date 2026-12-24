// The folder chooser dialog: lists the folders Core can see (and the system picker when it has one). It talks to Core, so it lives
// in the app; the generic Folders component in @workstation/ui takes it as its `chooser` prop.

import type {
  FolderListing,
  PickedPaths,
  PickerInfo,
} from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Hint,
  IconButton,
  Input,
  ScrollArea,
  Spinner,
  Toggle,
} from "@workstation/ui";
import { cn } from "cn";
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
import { read, request } from "@/lib/api.ts";

async function list(
  path: string | undefined,
  files: boolean,
  hidden: boolean,
): Promise<FolderListing | { error: string }> {
  const query = new URLSearchParams();
  if (path !== undefined) query.set("path", path);
  if (files) query.set("files", "1");
  if (hidden) query.set("hidden", "1");
  const answer = await request<FolderListing>("GET", `/api/folders?${query}`);
  return answer.ok ? answer.value : { error: answer.problem };
}

/** Whether Core can open the computer's own picker; asked once. */
let pickerAvailable: Promise<boolean> | undefined;
function usePickerAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    pickerAvailable ??= read<PickerInfo>("/api/picker").then(
      (info) => info?.available === true,
    );
    void pickerAvailable.then(setAvailable);
  }, []);
  return available;
}

/** The chooser dialog: browse Core's computer, or type a path. Folders opens it from its button; the message box uses it for files. */
export function FolderChooser({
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
    const answer = await request<PickedPaths>("POST", "/api/picker", {
      kind: files ? "files" : "folder",
      ...(listing === undefined ? {} : { start: listing.path }),
    });
    setNative(false);
    if (!answer.ok) return setProblem(answer.problem);
    if (answer.value.paths.length > 0) onChoose(answer.value.paths);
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
            type="button"
            label="Home folder"
            onClick={() => void go(listing?.home)}
          >
            <HouseIcon />
          </IconButton>
          <IconButton
            type="button"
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
          <Hint
            label={hidden ? "Hide hidden" : "Show hidden"}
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
          </Hint>
        </form>
        <ErrorLine className="text-sm">{problem}</ErrorLine>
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
