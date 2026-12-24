// Ends a studio's process, and every program it started, when Core is gone without having stopped it. It runs on a
// thread of its own, so a studio that never pauses is ended too.
import { workerData } from "node:worker_threads";

setInterval(() => {
  if (process.ppid !== workerData) process.kill(-process.pid, "SIGKILL");
}, 1_000);
