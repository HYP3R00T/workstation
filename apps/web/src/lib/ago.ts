// How long ago something was, in few letters.

/** How long ago, in the one largest unit: "now", "5m", "2h", "3d". */
export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** The same after a verb: "just now", "5m ago". */
export function agoPhrase(at: number, now: number): string {
  const time = ago(at, now);
  return time === "now" ? "just now" : `${time} ago`;
}

/** How long ago in words: "just now", "5 min ago", "2 h ago", then the date. */
export function agoInWords(time: number, now: number): string {
  const minutes = Math.round((now - time) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(time).toLocaleDateString();
}
