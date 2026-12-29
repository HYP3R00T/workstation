// The buttons at the right of the message box: sending after the answer while the agent works, Stop, and the main button,
// which follows `composerAction`.

import { ArrowUpIcon, ListPlusIcon, PlayIcon, SquareIcon } from "lucide-react";
import { BoxButton } from "./BoxButton.tsx";
import type { ComposerAction } from "./composer-state.ts";

export function ComposerButtons({
  action,
  sendKey,
  onQueue,
  onStop,
  onContinue,
}: {
  action: ComposerAction;
  /** The keys that send, as they are named to the owner. */
  sendKey: string;
  onQueue: () => void;
  onStop: () => void;
  onContinue: (() => void) | undefined;
}) {
  return (
    <>
      {action.alternate === "queue" ? (
        <BoxButton
          label="Send after this answer"
          shortcut="Alt+Enter"
          onClick={onQueue}
        >
          <ListPlusIcon />
        </BoxButton>
      ) : null}
      {action.stopBeside || action.primary === "stop" ? (
        <BoxButton
          label="Stop"
          shortcut="Esc Esc"
          primary={action.primary === "stop"}
          onClick={onStop}
        >
          <SquareIcon className="size-3 fill-current" />
        </BoxButton>
      ) : null}
      {action.primary === "continue" ? (
        <BoxButton
          label="Continue the stopped answer"
          shortcut="/continue"
          primary
          {...(onContinue === undefined ? {} : { onClick: onContinue })}
        >
          <PlayIcon className="size-3.5 fill-current" />
        </BoxButton>
      ) : null}
      {action.primary === "send" || action.primary === "steer" ? (
        <BoxButton
          label={action.primary === "steer" ? "Send now" : "Send"}
          shortcut={sendKey}
          primary
          submit
          disabled={action.disabled}
        >
          <ArrowUpIcon />
        </BoxButton>
      ) : null}
    </>
  );
}
