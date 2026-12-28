/** Where the things of a section lie, beside its title. */
export function PlacePath({ path }: { path: string }) {
  return (
    <span className="truncate font-mono text-xs font-normal text-muted-foreground max-sm:hidden">
      {path.replace(/^\/home\/[^/]+/, "~")}
    </span>
  );
}
