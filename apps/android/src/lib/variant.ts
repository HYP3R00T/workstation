// Which of the two apps this is (app.config.ts).
import Constants from "expo-constants";

/** Workstation Dev, which is connected to Workstation Dev on the computer. */
export const dev = Constants.expoConfig?.scheme === "workstation-dev";
