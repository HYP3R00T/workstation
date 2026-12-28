// A project's folders as a tree beside its conversation. A folder is read when it is opened, and a file opens in the
// viewer in place of the tree.
import type { FolderListing } from "@workstation/protocol";
import { cn, Spinner } from "@workstation/ui";
import { ChevronRightIcon, FolderIcon } from "lucide-react";
import { useState } from "react";
import { kindOf } from "@/lib/file-kinds.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { showFile } from "@/state/window/viewed-file.ts";
import { FileTypeIcon } from "./FileTypeIcon.tsx";

const STEP = 14;
const ROW =
  "flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-sm outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

export function FileExplorer({
  conversationId,
  folders,
}: {
  conversationId: number;
  folders: readonly string[];
}) {
  const [first] = folders;
  if (first === undefined) return null;
  return folders.length === 1 ? (
    <Folder conversationId={conversationId} path={first} depth={0} />
  ) : (
    <ul>
      {folders.map((path) => (
        <FolderRow
          key={path}
          conversationId={conversationId}
          name={path.split("/").at(-1) ?? path}
          path={path}
          depth={0}
        />
      ))}
    </ul>
  );
}

function Folder({
  conversationId,
  path,
  depth,
}: {
  conversationId: number;
  path: string;
  depth: number;
}) {
  const { value, failed } = useFetched<FolderListing>(
    `/api/folders?files=1&path=${encodeURIComponent(path)}`,
  );
  if (value === undefined)
    return failed ? (
      <p className="px-2 text-xs text-muted-foreground">Cannot be read</p>
    ) : (
      <Spinner className="m-1.5 size-4" />
    );
  if (value.folders.length + (value.files?.length ?? 0) === 0)
    return (
      <p
        className="py-1 text-xs text-muted-foreground"
        style={{ paddingLeft: depth * STEP + 26 }}
      >
        Empty
      </p>
    );
  return (
    <ul>
      {value.folders.map((folder) => (
        <FolderRow
          key={folder.path}
          conversationId={conversationId}
          depth={depth}
          {...folder}
        />
      ))}
      {(value.files ?? []).map((file) => (
        <li key={file.path}>
          <button
            type="button"
            disabled={kindOf(file.path) === undefined}
            onClick={() => showFile(conversationId, file.path)}
            style={{ paddingLeft: depth * STEP + 26 }}
            className={cn(ROW, "disabled:text-muted-foreground")}
          >
            <FileTypeIcon path={file.path} className="size-4" />
            <span className="truncate">{file.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function FolderRow({
  conversationId,
  name,
  path,
  depth,
}: {
  conversationId: number;
  name: string;
  path: string;
  depth: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{ paddingLeft: depth * STEP + 4 }}
        className={ROW}
      >
        <ChevronRightIcon
          className={cn(
            "transition-transform duration-(--motion-duration)",
            open && "rotate-90",
          )}
        />
        <FolderIcon />
        <span className="truncate">{name}</span>
      </button>
      {open ? (
        <Folder conversationId={conversationId} path={path} depth={depth + 1} />
      ) : null}
    </li>
  );
}
