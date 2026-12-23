// The files and folders the owner let a conversation's agent change besides the usual ones, each with a cross to take
// the yes back. Nothing is shown when there are none.
import type { ConversationSetup } from "@workstation/protocol";
import { IconButton, ListRow } from "@workstation/ui";
import { FolderPenIcon, XIcon } from "lucide-react";
import { SetupSection } from "./SetupSection.tsx";

const time = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function MayChange({
  places,
  onTakeBack,
}: {
  places: NonNullable<ConversationSetup["mayChange"]>;
  onTakeBack: (path: string) => void;
}) {
  if (places.length === 0) return null;
  return (
    <SetupSection id="may-change" title="May change" summary={places.length}>
      {places.map(({ path, until }) => {
        const name = path.split("/").pop();
        return (
          <ListRow
            key={path}
            icon={<FolderPenIcon />}
            title={name}
            meta={`until ${time.format(until)}`}
            hint={path}
            actions={
              <IconButton
                danger
                label={`Take back ${name}`}
                onClick={() => onTakeBack(path)}
              >
                <XIcon />
              </IconButton>
            }
          />
        );
      })}
    </SetupSection>
  );
}
