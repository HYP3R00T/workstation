// Whether this page is open on Core's own machine: Core listens on this machine's loopback address only, so a page
// served from a loopback name is. Actions that open apps on Core's machine (Open in terminal, Open in editor) are only
// offered here; from another device they would open on a screen nobody is looking at.
export function onCoreMachine(): boolean {
  const host = window.location.hostname;
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "::1" ||
    host.endsWith(".localhost")
  );
}
