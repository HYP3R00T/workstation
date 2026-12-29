import { createContext } from "react";

/** The conversation this is drawn in: a path in it is relative to its project's folder, and what it opens is its own. */
export const FilesContext = createContext<number | undefined>(undefined);
