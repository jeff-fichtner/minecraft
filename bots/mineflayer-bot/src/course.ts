import type { Vec3 } from "vec3";

/** Where a tunnel or a staircase goes: along one of the four directions, and up, down or level. */
export interface Course {
  heading: number;
  dy: -1 | 0 | 1;
}

/** How far ahead the player thinks of what it knows to be in the way. */
const FORESIGHT = 12;

/** Whether water, lava or a drop at a place would be behind the wall, the floor or the ceiling of a player who is in a block. */
const isBeside = (place: Vec3, feet: Vec3) =>
  Math.abs(place.x - feet.x) <= 1 && Math.abs(place.z - feet.z) <= 1 && place.y >= feet.y - 1 && place.y <= feet.y + 2;

/** Whether the player gets along this way without coming upon anything it knows to be in the way. */
function isFree(from: Vec3, { x, z }: Vec3, dy: number, blocked: Vec3[]): boolean {
  // Going up it first opens what is above its head.
  const head = dy === 1 ? [from.offset(0, 1, 0)] : [];
  return [...head, ...Array.from({ length: FORESIGHT }, (_, i) => from.offset(x * (i + 1), dy * (i + 1), z * (i + 1)))]
    .every((feet) => !blocked.some((place) => isBeside(place, feet)));
}

/**
 * Which way to go on: up or down as wanted, or else level, or else whatever is free; straight on, or else to a side. Back comes
 * after all of these, for that way leads through what the player has seen. Nothing when every way is blocked.
 */
export function chooseCourse(from: Vec3, headings: Vec3[], heading: number, wanted: -1 | 0 | 1, blocked: Vec3[]): Course | undefined {
  const near = blocked.filter((place) => place.distanceTo(from) < 2 * FORESIGHT);
  for (const turns of [[0, 1, 3], [2]]) {
    for (const dy of new Set([wanted, 0, -1, 1] as const)) {
      const free = turns.map((turn) => (heading + turn) % headings.length).find((turn) => isFree(from, headings[turn]!, dy, near));
      if (free !== undefined) {
        return { heading: free, dy };
      }
    }
  }
  return undefined;
}
