// Runs inside the closed-off network of a project whose sites are limited, and is all that leads out of it: what comes
// to the proxy's port goes to Core's proxy (network.ts), and Core reaches a server in there through the other socket,
// saying its port in two bytes first.
import { connect, createServer } from "node:net";

const [proxy, inward, port] = process.argv.slice(2);

const join = (one, two) => {
  one.pipe(two).pipe(one);
  for (const [from, to] of [
    [one, two],
    [two, one],
  ]) {
    from.on("error", () => to.destroy());
    from.on("close", () => to.destroy());
  }
};

createServer((socket) => {
  socket.on("error", () => {});
  socket.once("data", (first) => {
    socket.pause();
    const to = connect({ port: first.readUInt16BE(0), host: "localhost" });
    if (first.length > 2) to.write(first.subarray(2));
    join(socket, to);
  });
}).listen(inward, () =>
  createServer((socket) => join(socket, connect(proxy))).listen(
    Number(port),
    "127.0.0.1",
    () => process.stdout.write("ready\n"),
  ),
);
