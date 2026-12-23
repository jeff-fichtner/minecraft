import type { NBTData } from "nbtify";
import { differences } from "./compare.ts";
import { readTree, writeTree, type CompoundTag } from "./nbt.ts";

/**
 * Whether values read from these bytes and written again are the same contents. The names in a compound may come out in
 * another order, which neither the game nor the format gives a meaning to; anything lost would change the length.
 */
export async function comesBack(tree: NBTData<CompoundTag>, bytes: Buffer): Promise<"same bytes" | "same contents" | "different"> {
  const written = await writeTree(tree);
  if (written.equals(bytes)) {
    return "same bytes";
  }
  const isSame = written.length === bytes.length && differences(tree.data, (await readTree(written)).data).next().done === true;
  return isSame ? "same contents" : "different";
}

/** Reads values that are going to be written again, and refuses bytes that wouldn't come back the same. */
export async function readTreeToWrite(bytes: Buffer, name: string): Promise<NBTData<CompoundTag>> {
  const tree = await readTree(bytes);
  if (await comesBack(tree, bytes) === "different") {
    throw new Error(`${name} doesn't come back the same when it is written unchanged, so it is not used`);
  }
  return tree;
}
