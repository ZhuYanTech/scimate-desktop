import { basename, join } from "node:path";
import { cpSync, rmSync } from "node:fs";

/** Assemble independently built packages inside the caller's staging directory. */
export function mountSite(landingDist, sections) {
  for (const [route, source] of sections) {
    const target = join(landingDist, route);
    rmSync(target, { recursive: true, force: true });
    cpSync(source, target, {
      recursive: true,
      filter: (file) => basename(file) !== ".penguin-refs-generated",
    });
  }
}
