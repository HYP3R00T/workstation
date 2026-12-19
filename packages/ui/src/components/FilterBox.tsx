import { cn } from "cn";
import { SearchIcon, XIcon } from "lucide-react";

/** A compact filter box; clearing it is the X. */
export function FilterBox({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** Its width, when not the usual one beside other controls. */
  className?: string;
}) {
  return (
    <label className={cn("relative flex h-7 w-44 items-center", className)}>
      <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
      <input
        aria-label={label}
        placeholder="Filter"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-full rounded-md border border-input bg-muted/40 pr-6 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      />
      {value === "" ? null : (
        <button
          type="button"
          aria-label="Clear filter"
          onClick={() => onChange("")}
          className="absolute right-1.5 text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </label>
  );
}
