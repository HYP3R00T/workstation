// The images and files that will go with the message, above its text.

import type { StudioSelection } from "@workstation/protocol";
import { InputGroupAddon } from "@workstation/ui";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FileChip } from "@/features/files/FileChip.tsx";
import { SelectionChip } from "@/features/studios/SelectionChip.tsx";
import type { Attached, AttachedFile } from "./composer-images.ts";

export function AttachedRow({
  images,
  files,
  selection,
  onRemoveSelection,
  onRemoveImage,
  onRemoveFile,
}: {
  images: readonly Attached[];
  files: readonly AttachedFile[];
  /** What is selected in the studio beside the chat. */
  selection: StudioSelection | undefined;
  onRemoveSelection: () => void;
  onRemoveImage: (index: number) => void;
  onRemoveFile: (index: number) => void;
}) {
  if (images.length + files.length === 0 && selection === undefined)
    return null;
  return (
    <InputGroupAddon align="block-start" className="flex-wrap gap-2 px-3 pt-3">
      {selection === undefined ? null : (
        <Removable label="Leave out the selection" onRemove={onRemoveSelection}>
          <SelectionChip selection={selection} />
        </Removable>
      )}
      {images.map((image, index) => (
        <Removable
          key={image.url}
          label={`Remove image ${index + 1}`}
          onRemove={() => onRemoveImage(index)}
        >
          <img
            src={image.url}
            alt={`Attachment ${index + 1}`}
            className="size-14 rounded-lg object-cover"
          />
        </Removable>
      ))}
      {files.map((file, index) => (
        <Removable
          // biome-ignore lint/suspicious/noArrayIndexKey: two files may have the same name
          key={`${file.name}-${index}`}
          label={`Remove ${file.name}`}
          onRemove={() => onRemoveFile(index)}
        >
          <FileChip path={file.name} />
        </Removable>
      ))}
    </InputGroupAddon>
  );
}

export function Removable({
  label,
  onRemove,
  children,
}: {
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <span className="group relative">
      {children}
      <button
        type="button"
        aria-label={label}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </span>
  );
}
