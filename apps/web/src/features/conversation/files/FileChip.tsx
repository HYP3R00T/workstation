// A file a message carries: its icon and name. A click opens it in the panel, once Core keeps it.
import { Hint } from "@workstation/ui";
import { kindOf, nameOf } from "@/lib/file-kinds.ts";
import { useOpenFile } from "@/state/window/viewed-file.ts";
import { FileTypeIcon } from "./FileTypeIcon.tsx";

export function FileChip({ path }: { path: string }) {
  const open = useOpenFile();
  const kept = path.includes("/");
  const look =
    "flex h-9 max-w-56 items-center gap-2 rounded-lg bg-muted px-2.5 text-xs text-foreground";
  const inside = (
    <>
      <FileTypeIcon
        path={path}
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="truncate">{nameOf(path)}</span>
    </>
  );
  if (!kept || open === undefined || kindOf(path) === undefined)
    return <span className={look}>{inside}</span>;
  return (
    <Hint
      label={path}
      render={
        <button
          type="button"
          aria-label={`Open ${nameOf(path)}`}
          onClick={() => open(path)}
          className={`${look} hover:bg-accent`}
        />
      }
    >
      {inside}
    </Hint>
  );
}
