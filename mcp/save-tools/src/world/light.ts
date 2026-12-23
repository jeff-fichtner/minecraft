import { compounds, numberOf, type CompoundTag } from "./nbt.ts";
import type { Path } from "./world.ts";

const IS_LIT = "isLightOn";
const LAYERS = ["BlockLight", "SkyLight"];

/** Whether a chunk's bytes hold any light. */
export function needsErasing(bytes: Buffer): boolean {
  return [IS_LIT, ...LAYERS].some((name) => bytes.includes(name));
}

/**
 * Takes a chunk's light away, as the game does when it is asked to erase cached data: it works the light out again when it
 * loads the chunk. It has to go from every chunk of the dimension, because light doesn't flow out of a chunk that still has
 * its own into one that is lit anew.
 */
export function eraseLight(chunk: CompoundTag): void {
  delete chunk[IS_LIT];
  for (const section of compounds(chunk.sections)) {
    LAYERS.forEach((layer) => delete section[layer]);
  }
}

/** Every place in a chunk where light is kept. */
export function lightPaths(chunk: CompoundTag): Path[] {
  return [[IS_LIT], ...compounds(chunk.sections).flatMap((section) => LAYERS.map((layer) => ["sections", `Y${numberOf(section.Y)}`, layer]))];
}
