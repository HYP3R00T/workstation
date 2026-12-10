import { Ping } from "./protocol/index.ts";

const ping = Ping.parse({ type: "ping", from: "core" });
console.log(`core: ${ping.type} from ${ping.from}`);
