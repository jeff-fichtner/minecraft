import type { World } from "../world/world.ts";

/** One thing an edit changes, and how it is read from a world: from the first for the old value, from the copy for the new. */
export interface Reading {
  what: string;
  read(world: World): Promise<unknown>;
}

export interface Change {
  what: string;
  from: unknown;
  to: unknown;
}
