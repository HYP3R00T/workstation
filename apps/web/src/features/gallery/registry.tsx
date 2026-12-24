// The gallery's list: the components Workstation builds on top of the shadcn/ui primitives, in two tiers. Tier 2 are
// building blocks (a button, a chip, a hint), tier 3 complete components a page is made of (a section, a settings row,
// a dialog), and tier 4 the large parts studios are made of, from @workstation/parts. Tier 1, the primitives themselves, is not listed. To add one, write its example in examples.tsx and add ONE
// entry here; the list sorts itself, so the order here does not matter.
import type { ComponentType } from "react";
import {
  ChoiceCardExample,
  DialogShellExample,
  ErrorLineExample,
  FilterBoxExample,
  FoldersExample,
  HintExample,
  IconButtonExample,
  InfoTipExample,
  ListRowExample,
  OnboardingExample,
  PageHeaderExample,
  PanelHeaderExample,
  PickersExample,
  SectionExample,
  SegmentedExample,
  SettingsRowExample,
  StatusIconExample,
  SwitchGroupExample,
} from "./examples.tsx";
import {
  BoardExample,
  CalendarExample,
  CanvasExample,
  ChartExample,
  EditorExample,
  ModelExample,
  PlayerExample,
  TableExample,
  TimelineExample,
} from "./parts.tsx";

export type GalleryEntry = {
  id: string;
  title: string;
  /** 2: a building block used inside others; 3: a complete component a page is made of; 4: a large one for a studio. */
  tier: 2 | 3 | 4;
  /** Its file, shown in the Code tab: inside the package when `from` is @workstation/ui, else from apps/web/src. */
  source: string;
  /** Where it can be imported from. */
  from: "@workstation/ui" | "@workstation/parts" | "apps/web";
  /** The example drawn in the preview, with fixture props. */
  example: ComponentType;
  /** A width to start at, in px; the full width when left out. */
  width?: number;
};

export const TIERS = [
  { tier: 2, title: "Building blocks" },
  { tier: 3, title: "Complete components" },
  { tier: 4, title: "Parts for studios" },
] as const;

const UI = "components";

const part = (id: string, title: string, example: ComponentType) =>
  ({
    id: `part-${id}`,
    title,
    tier: 4,
    source: `${id}.tsx`,
    from: "@workstation/parts",
    example,
  }) as const;

const ENTRIES: readonly GalleryEntry[] = [
  part("board", "Board", BoardExample),
  part("calendar", "Calendar", CalendarExample),
  part("canvas", "Canvas", CanvasExample),
  part("chart", "Chart & Sparkline", ChartExample),
  part("editor", "Editor", EditorExample),
  part("model", "ModelView", ModelExample),
  part("player", "Player", PlayerExample),
  part("table", "DataTable", TableExample),
  part("timeline", "Timeline", TimelineExample),
  {
    id: "onboarding",
    title: "Onboarding",
    tier: 3,
    source: `${UI}/Onboarding.tsx`,
    from: "@workstation/ui",
    example: OnboardingExample,
  },
  {
    id: "pickers",
    title: "ColorChoice & GlyphChoice",
    tier: 2,
    source: `${UI}/pickers.tsx`,
    from: "@workstation/ui",
    example: PickersExample,
    width: 420,
  },
  {
    id: "hint",
    title: "Hint",
    tier: 2,
    source: `${UI}/Hint.tsx`,
    from: "@workstation/ui",
    example: HintExample,
    width: 460,
  },
  {
    id: "segmented",
    title: "Segmented",
    tier: 2,
    source: `${UI}/Segmented.tsx`,
    from: "@workstation/ui",
    example: SegmentedExample,
    width: 320,
  },
  {
    id: "error-line",
    title: "ErrorLine",
    tier: 2,
    source: `${UI}/ErrorLine.tsx`,
    from: "@workstation/ui",
    example: ErrorLineExample,
    width: 320,
  },
  {
    id: "filter-box",
    title: "FilterBox",
    tier: 2,
    source: `${UI}/FilterBox.tsx`,
    from: "@workstation/ui",
    example: FilterBoxExample,
    width: 320,
  },
  {
    id: "info-tip",
    title: "InfoTip",
    tier: 2,
    source: `${UI}/InfoTip.tsx`,
    from: "@workstation/ui",
    example: InfoTipExample,
    width: 420,
  },
  {
    id: "icon-button",
    title: "IconButton",
    tier: 2,
    source: `${UI}/IconButton.tsx`,
    from: "@workstation/ui",
    example: IconButtonExample,
    width: 520,
  },
  {
    id: "status-icon",
    title: "StatusIcon & StatusDot",
    tier: 2,
    source: `${UI}/StatusIcon.tsx`,
    from: "@workstation/ui",
    example: StatusIconExample,
    width: 560,
  },
  {
    id: "choice-card",
    title: "ChoiceCard & ChoiceGrid",
    tier: 3,
    source: `${UI}/ChoiceCard.tsx`,
    from: "@workstation/ui",
    example: ChoiceCardExample,
    width: 640,
  },
  {
    id: "dialog-shell",
    title: "DialogShell",
    tier: 3,
    source: `${UI}/DialogShell.tsx`,
    from: "@workstation/ui",
    example: DialogShellExample,
    width: 520,
  },
  {
    id: "folders",
    title: "Folders",
    tier: 3,
    source: `${UI}/Folders.tsx`,
    from: "@workstation/ui",
    example: FoldersExample,
  },
  {
    id: "list-row",
    title: "ListRow",
    tier: 3,
    source: `${UI}/ListRow.tsx`,
    from: "@workstation/ui",
    example: ListRowExample,
    width: 560,
  },
  {
    id: "page-header",
    title: "PageHeader",
    tier: 3,
    source: `${UI}/PageHeader.tsx`,
    from: "@workstation/ui",
    example: PageHeaderExample,
  },
  {
    id: "panel-header",
    title: "PanelHeader",
    tier: 3,
    source: `${UI}/PanelHeader.tsx`,
    from: "@workstation/ui",
    example: PanelHeaderExample,
    width: 420,
  },
  {
    id: "section",
    title: "Section",
    tier: 3,
    source: `${UI}/Section.tsx`,
    from: "@workstation/ui",
    example: SectionExample,
    width: 640,
  },
  {
    id: "settings-row",
    title: "SettingsRow & SettingsGroup",
    tier: 3,
    source: `${UI}/SettingsRow.tsx`,
    from: "@workstation/ui",
    example: SettingsRowExample,
    width: 640,
  },
  {
    id: "switch-group",
    title: "SwitchGroup",
    tier: 3,
    source: `${UI}/SwitchGroup.tsx`,
    from: "@workstation/ui",
    example: SwitchGroupExample,
    width: 520,
  },
];

/** By tier, each alphabetical by name. */
export const GALLERY: readonly GalleryEntry[] = [...ENTRIES].sort(
  (a, b) =>
    a.tier - b.tier ||
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
);
