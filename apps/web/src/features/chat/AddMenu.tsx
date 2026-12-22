// The "+" of the message box: files, images, and the marks that open a list.

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  InputGroupButton,
} from "@workstation/ui";
import {
  FileIcon,
  ImageIcon,
  PaperclipIcon,
  PlusIcon,
  SlashIcon,
} from "lucide-react";
import type { Mark } from "./ComposerHint.tsx";
import { TOKEN_ICONS } from "./token-icons.tsx";

export function AddMenu({
  images,
  paths,
  agents,
  onFiles,
  onImages,
  onChoose,
}: {
  images: boolean;
  /** There is a folder to mention paths of. */
  paths: boolean;
  agents: boolean;
  onFiles: () => void;
  onImages: () => void;
  onChoose: (mark: Mark) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton
            variant="ghost"
            size="icon-xs"
            aria-label="Add"
            className="size-7 rounded-full"
          />
        }
      >
        <PlusIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={12}
        className="min-w-52"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>Add</DropdownMenuLabel>
          <DropdownMenuItem onClick={onFiles}>
            <PaperclipIcon />
            Files and folders
          </DropdownMenuItem>
          {images ? (
            <DropdownMenuItem onClick={onImages}>
              <ImageIcon />
              Images
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => onChoose("/")}>
            <SlashIcon />
            Commands
          </DropdownMenuItem>
          {!agents ? null : (
            <DropdownMenuItem onClick={() => onChoose("#")}>
              <TOKEN_ICONS.agent />
              Agents
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onChoose("$")}>
            <TOKEN_ICONS.skill />
            Skills
          </DropdownMenuItem>
          {!paths ? null : (
            <DropdownMenuItem onClick={() => onChoose("@")}>
              <FileIcon />
              Mention a path
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
