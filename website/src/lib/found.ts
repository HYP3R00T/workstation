/** What the search knows of: a page, or a section of one. */
export interface Found {
  id: string;
  /** Its page, and for a section also its own heading. */
  page: string;
  heading: string;
  text: string;
}
