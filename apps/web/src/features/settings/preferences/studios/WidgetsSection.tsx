// Preferences › Studios & widgets › Widgets: every widget there is, whether it is on Home, its file, and the command that fills it.
import type { OwnWidget, WidgetInfo } from "@workstation/protocol";
import {
  Badge,
  ErrorLine,
  Hint,
  IconButton,
  ListRow,
  Section,
} from "@workstation/ui";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { layoutOf } from "@/features/apps/widgets/layout.ts";
import { AllowWidget } from "@/features/apps/widgets/OwnWidgetView.tsx";
import {
  arrange,
  deleteWidget,
  originalWidget,
  useWidgetState,
} from "@/features/apps/widgets/surfaces.ts";
import { useWidgets } from "@/features/apps/widgets/widgets.ts";

const HOME = "home";

export function WidgetsSection() {
  const state = useWidgetState();
  const widgets = [...useWidgets().values()].map(({ info }) => info);
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  if (state === undefined) return null;
  const home = layoutOf(state, HOME);
  const onHome = ({ id }: WidgetInfo) =>
    home.some(({ widget }) => widget === id);
  const own = new Map(state.own.map((widget) => [widget.id, widget]));
  const row = (info: WidgetInfo) => {
    const mine = own.get(info.id);
    return (
      <ListRow
        key={info.id}
        icon={<NamedIcon name={info.icon} />}
        title={info.title}
        meta={info.studio}
        label={`${info.title} details`}
        muted={!onHome(info)}
        {...(mine === undefined
          ? {}
          : {
              status: <Status widget={mine} />,
              actions: (
                <Actions
                  widget={mine}
                  onOriginal={() =>
                    void originalWidget(info.id).then(setProblem)
                  }
                  onDelete={() =>
                    setConfirm({
                      title: `Delete "${info.title}"?`,
                      description: "Its file is deleted.",
                      confirm: "Delete",
                      run: () => deleteWidget(info.id),
                    })
                  }
                />
              ),
              children: (
                <>
                  <PlaceLine path={mine.path} />
                  <AllowWidget info={mine} undo />
                </>
              ),
            })}
        switchProps={{
          checked: onHome(info),
          label: `${info.title} on Home`,
          onChange: (on) =>
            void arrange(
              HOME,
              on
                ? [...home, { widget: info.id, size: info.size }]
                : home.filter(({ widget }) => widget !== info.id),
            ).then(setProblem),
        }}
      />
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <ErrorLine className="px-2">{problem}</ErrorLine>
      <Section
        title="Widgets"
        info="A switch puts one on Home; a project's page has its own. Ask an agent to make or change one: each of yours is one file."
        count={`${widgets.filter(onHome).length}/${widgets.length}`}
        countLabel="widgets, and how many are on Home"
      >
        <div className="flex flex-col">{widgets.map(row)}</div>
      </Section>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}

function Status({ widget }: { widget: OwnWidget }) {
  if (widget.problem !== undefined)
    return (
      <Hint label={widget.problem} render={<Badge variant="destructive" />}>
        Problem
      </Hint>
    );
  if (widget.refresh !== undefined && widget.refresh.state !== "on")
    return <Badge variant="secondary">Waits for you</Badge>;
  return widget.shipped?.changed === true ? (
    <Badge variant="secondary">Changed</Badge>
  ) : null;
}

function Actions({
  widget: { title, shipped },
  onOriginal,
  onDelete,
}: {
  widget: OwnWidget;
  onOriginal: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      {shipped?.changed === true ? (
        <IconButton
          label={
            shipped.newer
              ? `Take the newer ${title}`
              : `Put ${title} back as it came`
          }
          onClick={onOriginal}
        >
          <RotateCcwIcon />
        </IconButton>
      ) : null}
      <IconButton danger label={`Delete ${title}`} onClick={onDelete}>
        <Trash2Icon />
      </IconButton>
    </>
  );
}
