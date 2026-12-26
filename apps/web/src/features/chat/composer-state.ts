// What the message box's main button does, and what Enter does, from the run's state. Durable has abort and
// continue but no pause, so Stop and Continue are the pause and resume pair.

export type ComposerState = {
  busy: boolean;
  /** The box holds text or images. */
  hasDraft: boolean;
  /** The last answer stopped or failed and can be continued. */
  canContinue: boolean;
};

export type ComposerAction = {
  /** The main button at the right of the box. */
  primary: "send" | "steer" | "stop" | "continue";
  /** The main button cannot be pressed. */
  disabled: boolean;
  /** A separate Stop beside it, so the run can be stopped while text is typed. */
  stopBeside: boolean;
  /** Enter (or the send shortcut) does this; the modifier (Alt+Enter) does `alternate`. */
  enter: "send" | "steer" | "none";
  /** `queue` waits for the answer, where `steer` joins the work under way. */
  alternate: "queue" | "none";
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
    return {
      primary: "steer",
      disabled: false,
      stopBeside: true,
      enter: "steer",
      alternate: "queue",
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
