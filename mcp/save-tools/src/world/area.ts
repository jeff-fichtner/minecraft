import { Refusal } from "../refusal.ts";
import { blockIndex, type Position } from "./blocks.ts";

/** A box of blocks, both corners in it. */
export interface Area {
  from: Position;
  to: Position;
}

export function areaOf(a: Position, b: Position): Area {
  for (const value of [a.x, a.y, a.z, b.x, b.y, b.z]) {
    if (!Number.isInteger(value)) {
      throw new Refusal("the corners of an area are whole numbers");
    }
  }
  return {
    from: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
    to: { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), z: Math.max(a.z, b.z) },
  };
}

export function isInArea({ from, to }: Area, { x, y, z }: Position): boolean {
  return x >= from.x && x <= to.x && y >= from.y && y <= to.y && z >= from.z && z <= to.z;
}

/** All of an area's chunks may be held in memory at once. */
const MOST_CHUNKS = 1024;

/** How many chunks an area lies in. */
export function countChunks({ from, to }: Area): number {
  return ((to.x >> 4) - (from.x >> 4) + 1) * ((to.z >> 4) - (from.z >> 4) + 1);
}

export function refuseLargeArea(area: Area): void {
  const count = countChunks(area);
  if (count > MOST_CHUNKS) {
    throw new Refusal(`the area lies in ${count} chunks; take at most ${MOST_CHUNKS} at a time`);
  }
}

/** The chunks an area lies in. */
export function* chunksOf({ from, to }: Area): Generator<{ x: number; z: number }> {
  for (let z = from.z >> 4; z <= to.z >> 4; z += 1) {
    for (let x = from.x >> 4; x <= to.x >> 4; x += 1) {
      yield { x, z };
    }
  }
}

/** The places of a section that lie in an area. */
export function indexesIn(area: Area, chunkX: number, sectionY: number, chunkZ: number): number[] {
  const low = { x: Math.max(area.from.x, chunkX * 16), y: Math.max(area.from.y, sectionY * 16), z: Math.max(area.from.z, chunkZ * 16) };
  const high = { x: Math.min(area.to.x, chunkX * 16 + 15), y: Math.min(area.to.y, sectionY * 16 + 15), z: Math.min(area.to.z, chunkZ * 16 + 15) };
  const indexes: number[] = [];
  for (let y = low.y; y <= high.y; y += 1) {
    for (let z = low.z; z <= high.z; z += 1) {
      for (let x = low.x; x <= high.x; x += 1) {
        indexes.push(blockIndex(x, y, z));
      }
    }
  }
  return indexes;
}

export function positionOf(index: number, chunkX: number, sectionY: number, chunkZ: number): Position {
  return { x: chunkX * 16 + (index & 15), y: sectionY * 16 + (index >> 8), z: chunkZ * 16 + ((index >> 4) & 15) };
}
