// The gallery's list: the components Workstation builds on top of the shadcn/ui primitives, in two tiers. Tier 2 are
// building blocks (a button, a chip, a hint), tier 3 complete components a page is made of (a section, a settings row,
// a dialog). Tier 1, the primitives themselves, is not listed. To add one, write its example in examples.tsx and add ONE
// entry here; the list sorts itself, so the order here does not matter.
import type { ComponentType } from "react";
import {
  ChipExample,
  ChoiceCardExample,
  CopyBlockExample,
  DialogShellExample,
  EmptyStateExample,
  FilterBoxExample,
  FoldersExample,
  HintExample,
  IconButtonExample,
  ListRowExample,
  PageBarExample,
  PageHeaderExample,
  PanelHeaderExample,
  PickersExample,
  PopoverCardExample,
  SectionExample,
  SegmentedControlExample,
  SettingsRowExample,
  StatusIconExample,
  StepSliderExample,
  SwitchGroupExample,
} from "./examples.tsx";

export type GalleryEntry = {
  id: string;
  title: string;
  /** 2: a building block used inside others; 3: a complete component a page is made of. */
  tier: 2 | 3;
  /** Its file, shown in the Code tab: inside the package when `from` is @workstation/ui, else from apps/web/src. */
  source: string;
  /** Where it can be imported from. */
  from: "@workstation/ui" | "apps/web";
  /** The example drawn in the preview, with fixture props. */
  example: ComponentType;
  /** A width to start at, in px; the full width when left out. */
  width?: number;
};

export const TIERS = [
  { tier: 2, title: "Building blocks" },
  { tier: 3, title: "Complete components" },
] as const;

const UI = "components";

const ENTRIES: readonly GalleryEntry[] = [
  {
    id: "chip",
    title: "Chip",
    tier: 2,
    source: `${UI}/Chip.tsx`,
    from: "@workstation/ui",
    example: ChipExample,
    width: 420,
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
    id: "copy-block",
    title: "CopyBlock",
    tier: 2,
    source: `${UI}/CopyBlock.tsx`,
    from: "@workstation/ui",
    example: CopyBlockExample,
    width: 520,
  },
  {
    id: "empty-state",
    title: "EmptyState",
    tier: 2,
    source: `${UI}/EmptyState.tsx`,
    from: "@workstation/ui",
    example: EmptyStateExample,
  },
  {
    id: "filter-box",
    title: "FilterBox",
    tier: 2,
    source: `${UI}/FilterBox.tsx`,
    from: "@workstation/ui",
    example: FilterBoxExample,
    width: 360,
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
    id: "icon-button",
    title: "IconButton",
    tier: 2,
    source: `${UI}/IconButton.tsx`,
    from: "@workstation/ui",
    example: IconButtonExample,
    width: 520,
  },
  {
    id: "page-bar",
    title: "PageBar",
    tier: 2,
    source: `${UI}/PageBar.tsx`,
    from: "@workstation/ui",
    example: PageBarExample,
  },
  {
    id: "popover-card",
    title: "PopoverCard",
    tier: 2,
    source: `${UI}/PopoverCard.tsx`,
    from: "@workstation/ui",
    example: PopoverCardExample,
    width: 460,
  },
  {
    id: "segmented-control",
    title: "SegmentedControl",
    tier: 2,
    source: `${UI}/SegmentedControl.tsx`,
    from: "@workstation/ui",
    example: SegmentedControlExample,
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
    id: "step-slider",
    title: "StepSlider",
    tier: 2,
    source: `${UI}/StepSlider.tsx`,
    from: "@workstation/ui",
    example: StepSliderExample,
    width: 640,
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

/** Tier 2 first, then tier 3, each alphabetical by name. */
export const GALLERY: readonly GalleryEntry[] = [...ENTRIES].sort(
  (a, b) =>
    a.tier - b.tier ||
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
);
