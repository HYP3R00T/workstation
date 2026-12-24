/**
 * A live line from Core: a WebSocket, because a browser gives all its tabs together six ordinary connections to one
 * address, and lines that stay open would soon hold them all. `lost` is called once when it ends by itself or never
 * opens. Returns what closes it.
 */
export function openLine<Event>(
  path: string,
  {
    open,
    event,
    lost,
  }: { open?: () => void; event: (event: Event) => void; lost: () => void },
): () => void {
  const socket = new WebSocket(
    new URL(path, window.location.href).href.replace(/^http/, "ws"),
  );
  let over = false;
  const close = () => {
    over = true;
    socket.close();
  };
  socket.onopen = () => !over && open?.();
  socket.onmessage = (message) =>
    !over && event(JSON.parse(message.data as string) as Event);
  socket.onclose = () => {
    if (over) return;
    over = true;
    lost();
  };
  return close;
}
