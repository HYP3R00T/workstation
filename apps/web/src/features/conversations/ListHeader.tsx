// The top of the conversation list: the coordinator above every project, and beside it a new conversation.

import type { Workspace } from "@workstation/protocol";
import { IconButton } from "@workstation/ui";
import { Columns2Icon, SquarePenIcon } from "lucide-react";
import { Avatar } from "@/components/Avatar.tsx";
import { Row } from "./ConversationRow.tsx";
import type { Actions } from "./list-types.ts";

export function ListHeader({
  workspace,
  selected,
  actions,
  onNew,
}: {
  workspace: Workspace;
  /** The coordinator's conversation is the one on screen. */
  selected: boolean;
  actions: Actions;
  onNew: () => void;
}) {
  const profile = workspace.profile;
  return (
    <div className="flex shrink-0 items-center pt-1.5 pr-2 pb-2">
      <div className="min-w-0 flex-1">
        <Row
          icon={
            // Larger than the icons below it, around the same middle, so the names stay in one line.
            <Avatar
              avatar={profile.avatar}
              color={profile.color}
              className="-mx-1 size-6 max-w-none"
            />
          }
          label={profile.name}
          strong
          selected={selected}
          onOpen={(event) => actions.open(workspace.coordinator, event.altKey)}
          opens={workspace.coordinator}
          contextOnly
          menu={[
            {
              kind: "item",
              label: "Open to the side",
              icon: <Columns2Icon />,
              run: () => actions.open(workspace.coordinator, true),
            },
          ]}
        />
      </div>
      <IconButton label="New conversation" onClick={onNew}>
        <SquarePenIcon />
      </IconButton>
    </div>
  );
}
