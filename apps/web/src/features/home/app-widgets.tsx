// The app's own widgets, added the way a studio's are. Their titles, icons and sizes are in the protocol, so that Core
// can name them to an agent.
import { APP_WIDGETS } from "@workstation/protocol";
import { ResultsList } from "@/features/projects/LatestResults.tsx";
import {
  addWidgets,
  useWidgetHost,
  type Widget,
} from "@/features/widgets/widgets.ts";
import { useNow } from "@/lib/use-now.ts";
import { Usage } from "./facts-cards.tsx";
import { ComingUp, Projects, Studios } from "./lists-cards.tsx";
import { WorkingNow } from "./WorkingNow.tsx";

function Results() {
  const { board, onOpen } = useWidgetHost();
  return (
    <ResultsList
      board={board}
      now={useNow(30_000)}
      onOpen={onOpen}
      onNew={undefined}
    />
  );
}

const DRAWN: Record<string, Omit<Widget, "info">> = {
  // Working now is there only while something works.
  "app/working": {
    component: WorkingNow,
    idle: ({ board }) => board.working.length === 0,
  },
  "app/usage": { component: Usage },
  "app/projects": { component: Projects },
  "app/studios": { component: Studios },
  "app/schedules": { component: ComingUp },
  "app/results": { component: Results },
};

addWidgets(
  APP_WIDGETS.flatMap((info) => {
    const drawn = DRAWN[info.id];
    return drawn === undefined ? [] : [{ info, ...drawn }];
  }),
);
