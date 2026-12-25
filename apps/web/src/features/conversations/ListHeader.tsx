// The top of the conversation list: the coordinator, above every project.

import type { Workspace } from "@workstation/protocol";
import { Columns2Icon } from "lucide-react";
import { Avatar } from "@/components/Avatar.tsx";
import { Row } from "./ConversationRow.tsx";
import type { Actions } from "./list-types.ts";

export function ListHeader({
  workspace,
  selected,
  actions,
}: {
  workspace: Workspace;
  /** The coordinator's conversation is the one on screen. */
  selected: boolean;
  actions: Actions;
}) {
  const profile = workspace.profile;
  return (
    <div className="shrink-0 pt-1.5 pb-2">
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
  );
}
