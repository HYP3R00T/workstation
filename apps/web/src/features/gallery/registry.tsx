// The gallery's list: every component Workstation builds on top of the shadcn/ui primitives. To add one, write its
// example in examples.tsx and add ONE entry here: nothing else needs to change. The list, the preview and the Code tab
// all read this array. Entries from @workstation/ui are the ones studios import by that name.
// A component that is only a primitive with a class name does not belong here, or in the package.
import type { ComponentType } from "react";
import {
  ControlButtonExample,
  FoldersExample,
  FoldGroupExample,
  PageControlsExample,
  PickersExample,
  RowsExample,
  SettingsRowExample,
} from "./examples.tsx";

export type GalleryEntry = {
  id: string;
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

export const GALLERY: readonly GalleryEntry[] = [
  {
    id: "control-button",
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
    title: "Folders",
    about:
      "List, switch, add (button, drop, paste) and remove folders; counts, badges and groups are optional.",
    source: `${UI}/Folders.tsx`,
    from: "@workstation/ui",
    example: FoldersExample,
  },
  {
    id: "rows",
    title: "Section",
    about:
      "A heading with controls over rows: icon, name, meta, chips, actions and a switch; a row opens when it has content.",
    source: `${UI}/settings-parts.tsx`,
    from: "@workstation/ui",
    example: RowsExample,
  },
  {
    id: "fold-group",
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
    title: "PageBar",
    about:
      "PageBar with a count, a filter and an icon segment for choosing a view.",
    source: `${UI}/settings-parts.tsx`,
    from: "@workstation/ui",
    example: PageControlsExample,
  },
  {
    id: "settings-row",
    title: "SettingsRow",
    about: "A name on the left and one control column of a fixed width.",
    source: "features/preferences/layout.tsx",
    from: "apps/web",
    example: SettingsRowExample,
    width: 560,
  },
  {
    id: "pickers",
    title: "Pickers",
    about: "A grid of colours or symbols, one ringed when chosen.",
    source: `${UI}/pickers.tsx`,
    from: "@workstation/ui",
    example: PickersExample,
    width: 420,
  },
];
