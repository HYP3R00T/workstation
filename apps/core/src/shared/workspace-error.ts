// A refusal about projects, conversations or agents.
import { RequestError } from "./errors.ts";

/** A request Core refuses, with the status and message the browser gets. */
export class WorkspaceError extends RequestError {}
