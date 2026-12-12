// What a drop on the project dialog's folder area can say about folders: a browser gives no real path for a dropped
// folder, so only text that is one counts.

/** The absolute folder paths a drop carries as text: `file://` links or plain paths, one per line. */
export function pathsFromDrop(data: {
  getData(type: string): string;
}): string[] {
  const text = `${data.getData("text/uri-list")}\n${data.getData("text/plain")}`;
  const paths: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim();
    if (entry === "" || entry.startsWith("#")) continue;
    let path: string | undefined;
    if (entry.startsWith("file://")) {
      try {
        path = decodeURIComponent(new URL(entry).pathname);
      } catch {}
    } else if (/^(\/|[A-Za-z]:[\\/])/.test(entry)) path = entry;
    if (path !== undefined && !paths.includes(path)) paths.push(path);
  }
  return paths;
}
