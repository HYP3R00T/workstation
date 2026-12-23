// Where widgets are drawn: the whole app, or a project's page.
import type { Workspace } from "@workstation/protocol";
import { createContext } from "react";

export type WidgetPlace = {
  workspace: Workspace | undefined;
  projectId?: string;
};

export const WidgetPlaceContext = createContext<WidgetPlace>({
  workspace: undefined,
});
