// Folders and files on the owner's computer: browsing them, picking them and opening them in an app.
import { z } from "zod";

/**
 * `GET /api/folders?path=`: the folders inside one folder on Core's machine, for choosing a project's folders. With
 * `files=1` its files too, and with `hidden=1` the hidden ones (names starting with a dot).
 */
export const FolderListing = z.object({
  /** The folder listed, absolute. Without `path`, the owner's home. */
  path: z.string(),
  /** Its parent; absent at the root. */
  parent: z.string().optional(),
  /** The owner's home folder, to jump back to. */
  home: z.string(),
  folders: z.array(z.object({ name: z.string(), path: z.string() })),
  /** Whether what is changed in it can start programs outside Workstation's fence. */
  starts: z.boolean().optional(),
  /** With `files=1`, the files in it too. */
  files: z.array(z.object({ name: z.string(), path: z.string() })).optional(),
});

export type FolderListing = z.infer<typeof FolderListing>;

/** `GET /api/used-folders`: where the owner lately worked with other programs, such as Claude Code, and no project is yet. */
export const UsedFolder = z.object({
  path: z.string(),
  name: z.string(),
  lastAt: z.number(),
  /** As in a listing. */
  starts: z.boolean().optional(),
});

export type UsedFolder = z.infer<typeof UsedFolder>;

/** What a yes to such a place means, on a card and where the owner adds it to a project. */
export const STARTS_PROGRAMS =
  "What is changed here can start programs outside Workstation's fence.";

/** `GET /api/picker`: whether Core can open this computer's own file picker (it needs a desktop). */
export const PickerInfo = z.object({ available: z.boolean() });

export type PickerInfo = z.infer<typeof PickerInfo>;

/** `POST /api/picker`: open the computer's own picker for a folder, or for files. Answers `{ paths }`, empty on Cancel. */
export const OpenPicker = z.object({
  kind: z.enum(["folder", "files"]),
  start: z.string().min(1).max(4096).optional(),
});

export type OpenPicker = z.infer<typeof OpenPicker>;

export const PickedPaths = z.object({ paths: z.array(z.string()) });

export type PickedPaths = z.infer<typeof PickedPaths>;

/** `GET /api/workspace-folders`: the folders the global coordinator works in, with whether each still exists. */
export const WorkspaceFolders = z.object({
  folders: z.array(z.object({ path: z.string(), exists: z.boolean() })),
});

export type WorkspaceFolders = z.infer<typeof WorkspaceFolders>;

/** `PUT /api/workspace-folders`: add a folder by path, or forget one. */
export const SetWorkspaceFolders = z.object({
  add: z.string().min(1).optional(),
  remove: z.string().min(1).optional(),
});

export type SetWorkspaceFolders = z.infer<typeof SetWorkspaceFolders>;

/** A terminal app or editor Core found on its machine (`GET /api/open-in`). */
export const OpenApp = z.object({
  id: z.string(),
  name: z.string(),
  /** Runs inside a terminal app, such as Neovim. */
  inTerminal: z.boolean().optional(),
});

export type OpenApp = z.infer<typeof OpenApp>;

export const OpenInApps = z.object({
  terminals: z.array(OpenApp),
  editors: z.array(OpenApp),
});

export type OpenInApps = z.infer<typeof OpenInApps>;

/** `POST /api/open-in`: open one of the workspace's folders in the chosen terminal or editor (General › Open in). */
export const OpenIn = z.object({
  kind: z.enum(["terminal", "editor"]),
  folder: z.string().min(1).max(4096),
  /** A file in it to open too, in the editor; its whole path. */
  file: z.string().min(1).max(4096).optional(),
});

export type OpenIn = z.infer<typeof OpenIn>;
