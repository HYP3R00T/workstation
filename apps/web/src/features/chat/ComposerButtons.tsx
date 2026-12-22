// The buttons at the right of the message box: what a message does while the agent works, Stop, and the main button, which
// follows `composerAction`.

import {
  ArrowUpIcon,
  CornerDownRightIcon,
  ListPlusIcon,
  PlayIcon,
  SquareIcon,
} from "lucide-react";
import { BoxButton } from "./BoxButton.tsx";
import type { ComposerAction, WhenBusy } from "./composer-state.ts";

export function ComposerButtons({
  action,
  busy,
  whenBusy,
  sendKey,
  onWhenBusy,
  onStop,
  onContinue,
}: {
  action: ComposerAction;
  busy: boolean;
  whenBusy: WhenBusy;
  /** The keys that send, as they are named to the owner. */
  sendKey: string;
  onWhenBusy: (choice: WhenBusy) => void;
  onStop: () => void;
  onContinue: (() => void) | undefined;
}) {
  return (
    <>
      {busy ? (
        <fieldset
          aria-label="A message sent while the agent works"
          className="m-0 flex rounded-full border-0 bg-muted p-0.5"
        >
          <BoxButton
            label="Steer: join the work now"
            shortcut={whenBusy === "steer" ? sendKey : "Alt+Enter"}
            pressed={whenBusy === "steer"}
            inset
            onClick={() => onWhenBusy("steer")}
          >
            <CornerDownRightIcon />
          </BoxButton>
          <BoxButton
            label="Queue: send after the answer"
            shortcut={whenBusy === "queue" ? sendKey : "Alt+Enter"}
            pressed={whenBusy === "queue"}
            inset
            onClick={() => onWhenBusy("queue")}
          >
            <ListPlusIcon />
          </BoxButton>
        </fieldset>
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
      {action.primary === "steer" || action.primary === "queue" ? (
        <BoxButton
          label={action.primary === "steer" ? "Steer" : "Queue"}
          shortcut={sendKey}
          primary
          submit
        >
          {action.primary === "steer" ? (
            <CornerDownRightIcon />
          ) : (
            <ListPlusIcon />
          )}
        </BoxButton>
      ) : null}
      {action.primary === "send" ? (
        <BoxButton
          label="Send"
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
