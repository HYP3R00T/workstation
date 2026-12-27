// What agents make for the owner to see in the app itself: the widgets and the artifacts, with the tools that make them.
import { Artifacts } from "./artifacts/artifacts.ts";
import { artifactTools, printed, widgetTools } from "./builtins/kernel.ts";
import type { ConversationHost } from "./conversation/host.ts";
import type { Logger } from "./logging/logger.ts";
import type { DataFolder } from "./storage/home.ts";
import type { StudioHost } from "./studios/host.ts";
import { WidgetHost } from "./widgets/host.ts";

export async function openShown({
  studios,
  ...options
}: {
  data: DataFolder;
  yeses: string;
  conversations: ConversationHost;
  studios: StudioHost;
  log: Logger;
  watch: boolean;
}): Promise<{ widgets: WidgetHost; artifacts: Artifacts; close: () => void }> {
  const artifacts = await Artifacts.open({
    ...options,
    folder: options.data.artifacts,
    print: printed,
  });
  const widgets = await WidgetHost.open({
    ...options,
    fromStudios: () =>
      studios
        .list()
        .studios.flatMap(({ enabled, widgets }) =>
          enabled ? (widgets ?? []) : [],
        ),
  });
  artifactTools.artifacts = artifacts;
  widgetTools.host = widgets;
  return {
    widgets,
    artifacts,
    close: () => {
      widgets.close();
      artifacts.close();
      artifactTools.artifacts = undefined;
      widgetTools.host = undefined;
    },
  };
}
