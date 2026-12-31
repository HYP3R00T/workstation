// What opens from the branch in the status bar: the repository's worktrees and branches. A press on a branch switches
// the folder of the conversation in view to it, one on a worktree goes to the conversation that works there. Core
// refuses what would lose something, and its reason shows under the list; while an agent works in the folder it wants a
// second press.
import type { Branches, ListedBranch } from "@workstation/protocol";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  ErrorLine,
  Hint,
  Spinner,
} from "@workstation/ui";
import { FileDiffIcon, FolderGit2Icon, GitBranchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ago } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { openConversation } from "@/state/window/tabs.ts";

/** With more branches than this, there is a field to find one. */
const MANY = 8;

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What is typed stands in the name as it is: branches that only have its letters somewhere are no help. */
const holds = (_: string, typed: string, words?: string[]) =>
  words?.some((word) => word.toLowerCase().includes(typed.trim().toLowerCase()))
    ? 1
    : 0;

export function BranchList({
  query,
  place,
  onReview,
  onSwitched,
  onClose,
}: {
  /** What Core is asked about, as in an address, and the same for a change. */
  query: string;
  place: { conversation: number } | { project: string };
  /** Shows what the branch changes; not there without a conversation to talk about it in. */
  onReview: (() => void) | undefined;
  onSwitched: () => void;
  onClose: () => void;
}) {
  const { value, failed } = useFetched<Branches>(`/api/git/branches?${query}`);
  const [switching, setSwitching] = useState<string>();
  const [refused, setRefused] = useState<{
    ref: string;
    why: string;
    /** A second press does it. */
    again: boolean;
  }>();
  const under = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const ready = value !== undefined;
  // The keys work at once, also without the field.
  useEffect(() => {
    if (ready) (list.current?.querySelector("input") ?? list.current)?.focus();
  }, [ready]);
  if (value === undefined)
    return failed ? (
      <ErrorLine className="p-2">Core did not answer.</ErrorLine>
    ) : (
      <div className="flex justify-center p-4">
        <Spinner />
      </div>
    );

  const { worktrees, local, remote, changes } = value;
  const current = worktrees.find((tree) => tree.here)?.branch;
  // The current one first: the list opens at it, and what stands above stays in view.
  const own = [
    ...local.filter(({ name }) => name === current),
    ...local.filter(({ name }) => name !== current),
  ];
  const now = Date.now();

  const choose = async (ref: string) => {
    if (under.current) return;
    under.current = true;
    setSwitching(ref);
    const answer = await request("POST", "/api/git/switch", {
      ...place,
      ref,
      ...(refused?.ref === ref && refused.again ? { anyway: true } : {}),
    });
    under.current = false;
    setSwitching(undefined);
    if (answer.ok) {
      onSwitched();
      onClose();
      return;
    }
    setRefused({ ref, why: answer.problem, again: answer.status === 423 });
  };

  const branch = ({ ref, name, at, openIn }: ListedBranch) => {
    const checked = ref === `refs/heads/${current}`;
    const again = refused?.ref === ref && refused.again;
    return (
      <CommandItem
        key={ref}
        value={ref}
        keywords={[name]}
        checked={checked}
        onSelect={() => (checked ? onClose() : void choose(ref))}
      >
        <GitBranchIcon className="text-muted-foreground" />
        <Hint
          label={name}
          whenCut
          render={<span className="min-w-0 flex-1 truncate" />}
        >
          {name}
        </Hint>
        <span className="max-w-40 shrink-0 truncate pl-3 text-xs font-normal text-muted-foreground">
          {switching === ref ? (
            <Spinner className="size-3" />
          ) : again ? (
            <span className="text-foreground">Switch anyway</span>
          ) : openIn === undefined ? (
            ago(at, now)
          ) : (
            `in ${nameOf(openIn)}`
          )}
        </span>
      </CommandItem>
    );
  };

  return (
    <Command
      ref={list}
      filter={holds}
      defaultValue={current === undefined ? "" : `refs/heads/${current}`}
      className="p-0 outline-none"
    >
      {local.length + remote.length > MANY ? (
        <CommandInput placeholder="Find a branch…" />
      ) : null}
      <CommandList className="max-h-[min(24rem,60vh)]">
        <CommandEmpty>No branch matches.</CommandEmpty>
        {changes && onReview !== undefined ? (
          <CommandGroup>
            <CommandItem
              value="review"
              keywords={["Review changes"]}
              onSelect={() => {
                onClose();
                onReview();
              }}
            >
              <FileDiffIcon className="text-muted-foreground" />
              Review changes
            </CommandItem>
          </CommandGroup>
        ) : null}
        <CommandGroup heading="Worktrees">
          {worktrees.map(({ path, branch: on, commit, here, conversation }) => (
            <CommandItem
              key={path}
              value={path}
              keywords={[nameOf(path), on ?? commit ?? ""]}
              checked={here === true}
              onSelect={() => {
                if (here === true || conversation === undefined) return;
                onClose();
                openConversation(conversation);
              }}
            >
              <FolderGit2Icon className="text-muted-foreground" />
              <Hint
                label={path.replace(/^\/home\/[^/]+/, "~")}
                render={<span className="min-w-0 flex-1 truncate" />}
              >
                {nameOf(path)}
              </Hint>
              <span className="max-w-40 shrink-0 truncate pl-3 text-xs font-normal text-muted-foreground">
                {on ?? commit}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        {local.length === 0 ? null : (
          <CommandGroup heading="Branches">{own.map(branch)}</CommandGroup>
        )}
        {remote.length === 0 ? null : (
          <CommandGroup heading="Remote branches">
            {remote.map(branch)}
          </CommandGroup>
        )}
      </CommandList>
      {refused === undefined ? null : (
        <ErrorLine className="border-t border-border/70 px-3 py-2 wrap-anywhere">
          {refused.why}
        </ErrorLine>
      )}
    </Command>
  );
}
