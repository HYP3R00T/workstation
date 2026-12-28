/** What the file `core/running.json` says of the Core that runs, for the programs that look for it. */
export type Discovery = {
  pid: number;
  url: string;
  startedAt: string;
  protocol: number;
  page: string;
};
