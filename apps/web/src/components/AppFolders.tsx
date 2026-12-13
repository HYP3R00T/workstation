// The Folders component with this app's chooser (Core's folder listing and the system picker) plugged in.
import { Folders } from "@workstation/ui";
import type { ComponentProps } from "react";
import { FolderChooser } from "./FolderChooser.tsx";

export function AppFolders({
  files,
  start,
  ...props
}: Omit<ComponentProps<typeof Folders>, "chooser"> & {
  /** The chooser lists files too. */
  files?: boolean;
  /** Where the chooser starts; the last folder listed, or the home folder. */
  start?: string;
}) {
  return (
    <Folders
      {...props}
      chooser={(chooser) => (
        <FolderChooser
          {...chooser}
          {...(files === undefined ? {} : { files })}
          start={start ?? chooser.start}
        />
      )}
    />
  );
}
