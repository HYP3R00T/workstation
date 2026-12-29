// The "+" of the message box: files to send along, paths, and the marks that open a list.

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
  BookmarkIcon,
  FileIcon,
  FolderIcon,
  PaperclipIcon,
  PlusIcon,
  SlashIcon,
} from "lucide-react";
import { TOKEN_ICONS } from "@/features/conversation/chat/mentions/token-icons.tsx";
import { askedPrompt } from "@/state/settings/saved-prompts.ts";
import type { Mark } from "./ComposerHint.tsx";

export function AddMenu({
  upload,
  paths,
  agents,
  draft,
  onFiles,
  onUpload,
  onChoose,
}: {
  /** Files can be sent along. */
  upload: boolean;
  /** There is a folder to mention paths of. */
  paths: boolean;
  agents: boolean;
  /** What is typed, to keep as a prompt. */
  draft: string;
  onFiles: () => void;
  onUpload: () => void;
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
          {upload ? (
            <DropdownMenuItem onClick={onUpload}>
              <PaperclipIcon />
              Attach files
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={onFiles}>
            <FolderIcon />
            Files and folders by path
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onChoose("/")}>
            <SlashIcon />
            Commands and prompts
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
          {draft.trim() === "" ? null : (
            <DropdownMenuItem onClick={() => askedPrompt.set({ text: draft })}>
              <BookmarkIcon />
              Save as a prompt
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
