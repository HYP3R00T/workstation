// The devices a program in the fence has: what every program expects, terminals of its own, and the graphics cards for
// computing and drawing. All others are not there, one that is plugged in later included: a virtual keyboard could
// answer for the owner, and the camera, the microphones and the owner's terminals tell what they say and type.
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** The parts of a graphics card that compute and draw. What shows a picture on the screen is not among them. */
const GRAPHICS = /^(dri\/renderD\d+|nvidia\d+|nvidiactl|nvidia-uvm|kfd)$/;

export function devices(): string[] {
  const list = (folder: string) => {
    try {
      return readdirSync(join("/dev", folder)).map((name) =>
        join(folder, name),
      );
    } catch {
      return [];
    }
  };
  return [
    ...["--dev", "/dev"],
    ...[...list(""), ...list("dri")]
      .filter((name) => GRAPHICS.test(name))
      .map((name) => join("/dev", name))
      .flatMap((path) => ["--dev-bind-try", path, path]),
  ];
}
