// What the message box's main button does, and what Enter does, from the run's state. Durable 1.8.0 has abort and
// continue but no pause, so Stop and Continue are the pause and resume pair.

export type WhenBusy = "steer" | "queue";

export type ComposerState = {
  busy: boolean;
  /** The box holds text or images. */
  hasDraft: boolean;
  /** The last answer stopped or failed and can be continued. */
  canContinue: boolean;
  /** What a message sent while the agent works does: steer joins the work, queue waits for the answer. */
  whenBusy: WhenBusy;
};

export type ComposerAction = {
  /** The main button at the right of the box. */
  primary: "send" | "steer" | "queue" | "stop" | "continue";
  /** The main button cannot be pressed. */
  disabled: boolean;
  /** A separate Stop beside it, so the run can be stopped while text is typed. */
  stopBeside: boolean;
  /** Enter (or the send shortcut) does this; the modifier (Alt+Enter) does `alternate`. */
  enter: "send" | "steer" | "queue" | "none";
  alternate: "steer" | "queue" | "none";
};

export function composerAction(state: ComposerState): ComposerAction {
  if (state.busy) {
    if (!state.hasDraft)
      return {
        primary: "stop",
        disabled: false,
        stopBeside: false,
        enter: "none",
        alternate: "none",
      };
    const other = state.whenBusy === "steer" ? "queue" : "steer";
    return {
      primary: state.whenBusy,
      disabled: false,
      stopBeside: true,
      enter: state.whenBusy,
      alternate: other,
    };
  }
  if (state.hasDraft)
    return {
      primary: "send",
      disabled: false,
      stopBeside: false,
      enter: "send",
      alternate: "none",
    };
  if (state.canContinue)
    return {
      primary: "continue",
      disabled: false,
      stopBeside: false,
      enter: "none",
      alternate: "none",
    };
  return {
    primary: "send",
    disabled: true,
    stopBeside: false,
    enter: "none",
    alternate: "none",
  };
}
