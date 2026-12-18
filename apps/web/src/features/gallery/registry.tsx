// The gallery's list: every component Workstation builds on top of the shadcn/ui primitives. To add one, write its
// example in examples.tsx and add ONE entry here: nothing else needs to change. The list, the preview and the Code tab
// all read this array. Entries from @workstation/ui are the ones studios import by that name.
// A component that is only a primitive with a class name does not belong here, or in the package.
import type { ComponentType } from "react";
import {
  AvatarButtonExample,
  BadgeKbdExample,
  ButtonPrimitiveExample,
  ChoiceCardExample,
  ControlButtonExample,
  DataCardExample,
  DialogShellExample,
  FilterHeaderExample,
  FoldersExample,
  FoldGroupExample,
  HintExample,
  InputTextareaExample,
  ListRowExample,
  PageControlsExample,
  PageShellExample,
  PickersExample,
  PopoverCardExample,
  RowsExample,
  SegmentedControlExample,
  SelectSwitchExample,
  SettingsRowExample,
  SettingsSectionExample,
  StatusIconExample,
  StepSliderExample,
  TablePrimitiveExample,
  TabsPrimitiveExample,
  WorkspaceChromeExample,
} from "./examples.tsx";

export type GalleryGroup = "composite" | "primitive";

export type GalleryEntry = {
  id: string;
  group: GalleryGroup;
  title: string;
  /** One line: what it is for. */
  about: string;
  /** Its file, shown in the Code tab: inside the package when `from` is @workstation/ui, else from apps/web/src. */
  source: string;
  /** Where it can be imported from. */
  from: "@workstation/ui" | "apps/web";
  /** The example drawn in the preview, with fixture props. */
  example: ComponentType;
  /** A width to start at, in px; the full width when left out. */
  width?: number;
};

const UI = "components";
const PRIMITIVE = "ui";

export const GALLERY: readonly GalleryEntry[] = [
  {
    id: "control-button",
    group: "composite",
    title: "ControlButton",
    about:
      "The one way to draw an icon-only action (used 63 times across 32 files): a name is required, and it becomes the tooltip, with the shortcut.",
    source: `${UI}/ControlButton.tsx`,
    from: "@workstation/ui",
    example: ControlButtonExample,
    width: 520,
  },
  {
    id: "folders",
    group: "composite",
    title: "Folders",
    about:
      "Full-width grouped folder list with integrated add/drop footer; counts, badges and switches are optional.",
    source: `${UI}/Folders.tsx`,
    from: "@workstation/ui",
    example: FoldersExample,
  },
  {
    id: "rows",
    group: "composite",
    title: "Section",
    about:
      "A heading with controls over rows: icon, name, meta, chips, actions and a switch; a row opens when it has content.",
    source: `${UI}/settings-parts.tsx`,
    from: "@workstation/ui",
    example: RowsExample,
  },
  {
    id: "fold-group",
    group: "composite",
    title: "FoldGroup",
    about:
      "A group of rows that folds, with how many are on and one switch for all; each row one level in.",
    source: `${UI}/settings-parts.tsx`,
    from: "@workstation/ui",
    example: FoldGroupExample,
    width: 520,
  },
  {
    id: "page-controls",
    group: "composite",
    title: "PageBar",
    about:
      "PageBar with a count, a filter and an icon segment for choosing a view.",
    source: `${UI}/settings-parts.tsx`,
    from: "@workstation/ui",
    example: PageControlsExample,
  },
  {
    id: "settings-row",
    group: "composite",
    title: "SettingsRow & SettingSelect",
    about:
      "A name and hint on the left and one control column of a fixed width; `wide` gives the control the row's width.",
    source: `${UI}/preference-parts.tsx`,
    from: "@workstation/ui",
    example: SettingsRowExample,
    width: 560,
  },
  {
    id: "settings-section",
    group: "composite",
    title: "SettingsSection & Coming soon",
    about:
      "Every Preferences page is made of these: a titled section with a line, rows in a group, and greyed Coming soon rows for what is planned.",
    source: `${UI}/preference-parts.tsx`,
    from: "@workstation/ui",
    example: SettingsSectionExample,
    width: 640,
  },
  {
    id: "step-slider",
    group: "composite",
    title: "StepSlider",
    about:
      "A choice from ordered steps (a context size, a percentage) with the recommended steps marked and said in words.",
    source: `${UI}/preference-parts.tsx`,
    from: "@workstation/ui",
    example: StepSliderExample,
    width: 640,
  },
  {
    id: "choice-card",
    group: "composite",
    title: "ChoiceGrid & ChoiceCard",
    about:
      "Picking one of several looks, each drawn as itself (fonts, Home scenes), with a chosen ring and room for actions.",
    source: `${UI}/preference-parts.tsx`,
    from: "@workstation/ui",
    example: ChoiceCardExample,
    width: 640,
  },
  {
    id: "pickers",
    group: "composite",
    title: "Pickers",
    about: "A grid of colours or symbols, one ringed when chosen.",
    source: `${UI}/pickers.tsx`,
    from: "@workstation/ui",
    example: PickersExample,
    width: 420,
  },
  {
    id: "page-shell",
    group: "composite",
    title: "PageShell",
    about:
      "Unified page container with narrow/medium/wide presets, PageHeader, and Linear-style SettingsGroup.",
    source: `${UI}/PageShell.tsx`,
    from: "@workstation/ui",
    example: PageShellExample,
  },
  {
    id: "list-row",
    group: "composite",
    title: "ListRow",
    about:
      "Interactive row separating hover-revealed RowActions (12px, transparent) from aligned direct controls.",
    source: `${UI}/ListRow.tsx`,
    from: "@workstation/ui",
    example: ListRowExample,
    width: 600,
  },
  {
    id: "segmented-control",
    group: "composite",
    title: "SegmentedControl",
    about:
      "One segmented bar for mutually exclusive choices, with optional full-width and animation toggles.",
    source: `${UI}/SegmentedControl.tsx`,
    from: "@workstation/ui",
    example: SegmentedControlExample,
    width: 520,
  },
  {
    id: "dialog-shell",
    group: "composite",
    title: "DialogShell",
    about:
      "Standardized modal layout with size presets, scrollable body, sticky footer, and inline error slot.",
    source: `${UI}/DialogShell.tsx`,
    from: "@workstation/ui",
    example: DialogShellExample,
    width: 520,
  },
  {
    id: "popover-card",
    group: "composite",
    title: "PopoverCard",
    about:
      "Standardized popover container with card (p-3) and menu (p-1) density modes.",
    source: `${UI}/PopoverCard.tsx`,
    from: "@workstation/ui",
    example: PopoverCardExample,
    width: 460,
  },
  {
    id: "workspace-chrome",
    group: "composite",
    title: "WorkspaceChrome",
    about:
      "Interactive 4-region shell combining Primary, Secondary, Main, Right sidebars, and an ambient Status Bar.",
    source: `${UI}/WorkspaceChrome.tsx`,
    from: "@workstation/ui",
    example: WorkspaceChromeExample,
  },
  {
    id: "status-icon",
    group: "composite",
    title: "StatusIcon",
    about:
      "What a piece of work is doing, as one colour and one icon: working, waiting on you, failed, new result, stopped, done.",
    source: `${UI}/StatusIcon.tsx`,
    from: "@workstation/ui",
    example: StatusIconExample,
    width: 560,
  },
  {
    id: "hint",
    group: "composite",
    title: "Hint",
    about:
      "Styled Tooltip wrapper replacing native browser title= attributes for consistent timing and shortcuts.",
    source: `${UI}/Hint.tsx`,
    from: "@workstation/ui",
    example: HintExample,
    width: 460,
  },
  {
    id: "avatar-button",
    group: "composite",
    title: "AvatarButton",
    about:
      "Full-bleed avatar button for navigation rails so the Coordinator face stays large and easy to click.",
    source: `${UI}/AvatarButton.tsx`,
    from: "@workstation/ui",
    example: AvatarButtonExample,
    width: 460,
  },
  {
    id: "data-card",
    group: "composite",
    title: "DataCard",
    about:
      "Unified card surface with direct header control, metadata chips, and subtle hover-revealed actions.",
    source: `${UI}/DataCard.tsx`,
    from: "@workstation/ui",
    example: DataCardExample,
    width: 640,
  },
  {
    id: "filter-header",
    group: "composite",
    title: "FilterHeader",
    about:
      "Consistent secondary-sidebar and list header with title, count pill, actions, and integrated filter.",
    source: `${UI}/FilterHeader.tsx`,
    from: "@workstation/ui",
    example: FilterHeaderExample,
    width: 360,
  },
  {
    id: "primitive-button",
    group: "primitive",
    title: "Button",
    about:
      "Core shadcn/Base UI button primitive across all variants and sizes.",
    source: `${PRIMITIVE}/button.tsx`,
    from: "@workstation/ui",
    example: ButtonPrimitiveExample,
    width: 560,
  },
  {
    id: "primitive-input",
    group: "primitive",
    title: "Input & Textarea",
    about:
      "Core 1px-bordered text inputs, textareas, and InputGroup with leading addons.",
    source: `${PRIMITIVE}/input.tsx`,
    from: "@workstation/ui",
    example: InputTextareaExample,
    width: 520,
  },
  {
    id: "primitive-select-switch",
    group: "primitive",
    title: "Select & Switch",
    about: "Core Select dropdown, Switch toggle, and Slider primitives.",
    source: `${PRIMITIVE}/select.tsx`,
    from: "@workstation/ui",
    example: SelectSwitchExample,
    width: 480,
  },
  {
    id: "primitive-badge-kbd",
    group: "primitive",
    title: "Badge, Kbd & Status",
    about: "Core Badge variants, Kbd shortcut caps, Spinner, and Skeleton.",
    source: `${PRIMITIVE}/badge.tsx`,
    from: "@workstation/ui",
    example: BadgeKbdExample,
    width: 520,
  },
  {
    id: "primitive-tabs",
    group: "primitive",
    title: "Tabs & Collapsible",
    about: "Core Tabs and Collapsible disclosure primitives.",
    source: `${PRIMITIVE}/tabs.tsx`,
    from: "@workstation/ui",
    example: TabsPrimitiveExample,
    width: 520,
  },
  {
    id: "primitive-table",
    group: "primitive",
    title: "Table",
    about: "Core Table primitive with hairline row dividers.",
    source: `${PRIMITIVE}/table.tsx`,
    from: "@workstation/ui",
    example: TablePrimitiveExample,
    width: 560,
  },
];
