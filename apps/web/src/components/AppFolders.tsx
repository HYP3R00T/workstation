// The Folders component with this app's chooser (Core's folder listing and the system picker) plugged in. Where agents
// may change what is added, a folder that starts programs outside the fence is added after a yes to a dialog that says so.
import {
  type FolderListing,
  STARTS_PROGRAMS,
  type UsedFolder,
} from "@workstation/protocol";
import { Button, ErrorLine, Folders, Hint } from "@workstation/ui";
import { PlusIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { request } from "@/lib/api.ts";
import { ConfirmDialog, type ConfirmSpec } from "./dialogs.tsx";
import { FolderChooser } from "./FolderChooser.tsx";

/** More would be a list to read. */
const MOST_OFFERS = 6;

async function startsPrograms(path: string): Promise<boolean> {
  const query = new URLSearchParams({ path });
  const answer = await request<FolderListing>("GET", `/api/folders?${query}`);
  return answer.ok && answer.value.starts === true;
}

export function AppFolders({
  files,
  start,
  agentsChange = false,
  offers = [],
  onAdd,
  ...props
}: Omit<ComponentProps<typeof Folders>, "chooser"> & {
  /** The chooser lists files too. */
  files?: boolean;
  /** Where the chooser starts; the last folder listed, or the home folder. */
  start?: string;
  /** Agents may change what is in these folders. */
  agentsChange?: boolean;
  /** Folders to add with one click, under the list. */
  offers?: readonly UsedFolder[];
}) {
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const add = async (paths: string[]) => {
    const starts = agentsChange
      ? await Promise.all(paths.map(startsPrograms))
      : [];
    const named = paths.filter((_, at) => starts[at] === true);
    if (named.length === 0) return onAdd(paths);
    setConfirm({
      title: `Add ${named.join(", ")}?`,
      description: STARTS_PROGRAMS,
      confirm: "Add",
      run: async () => (await onAdd(paths)) ?? undefined,
    });
    return undefined;
  };
  return (
    <>
      <Folders
        {...props}
        onAdd={add}
        chooser={(chooser) => (
          <FolderChooser
            {...chooser}
            {...(files === undefined ? {} : { files })}
            start={start ?? chooser.start}
          />
        )}
      />
      {offers.length === 0 ? null : (
        <ul aria-label="Used lately" className="flex flex-wrap gap-1.5">
          {offers.slice(0, MOST_OFFERS).map(({ path, name }) => (
            <li key={path} className="min-w-0">
              <Hint
                label={path}
                render={
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    className="max-w-full"
                    onClick={async () =>
                      setProblem((await add([path])) ?? undefined)
                    }
                  />
                }
              >
                <PlusIcon />
                <span className="truncate">{name}</span>
              </Hint>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine>{problem}</ErrorLine>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </>
  );
}
