import assert from "node:assert/strict";
import { test } from "node:test";
import { Vec3 } from "vec3";
import { HEADINGS } from "../src/body.ts";
import { chooseCourse } from "../src/course.ts";

const HERE = new Vec3(0, 16, 0);
const choose = (wanted: -1 | 0 | 1, ...blocked: [number, number, number][]) =>
  chooseCourse(HERE, HEADINGS, 0, wanted, blocked.map(([x, y, z]) => new Vec3(x, y, z)));
/** Water on all four sides, some steps away. */
const RING: [number, number, number][] = [[8, 17, 0], [-8, 16, 0], [0, 16, 9], [0, 17, -7]];

test("it goes straight on where nothing is known to be in the way", () => {
  assert.deepEqual(choose(0), { heading: 0, dy: 0 });
  assert.deepEqual(choose(-1), { heading: 0, dy: -1 });
  assert.deepEqual(choose(0, [8, 19, 0], [8, 14, 0], [8, 16, 2]), { heading: 0, dy: 0 }, "above, below and beside the tunnel");
});

test("it turns aside before what it knows, or goes under it, and back last", () => {
  assert.deepEqual(choose(0, [8, 17, 0]), { heading: 1, dy: 0 });
  assert.deepEqual(choose(0, [8, 17, 0], [0, 15, 5]), { heading: 3, dy: 0 });
  assert.deepEqual(choose(0, [8, 17, 0], [0, 15, 5], [0, 15, -5]), { heading: 0, dy: -1 });
  const walls = [1, 3, 0].flatMap((heading) => [13, 16, 19].map((y): [number, number, number] => [2 * HEADINGS[heading]!.x, y, 2 * HEADINGS[heading]!.z]));
  assert.deepEqual(choose(0, ...walls), { heading: 2, dy: 0 });
});

test("shut in on all sides it goes under, or over", () => {
  assert.deepEqual(choose(0, ...RING), { heading: 0, dy: -1 });
  const floor = HEADINGS.map(({ x, z }): [number, number, number] => [2 * x, 13, 2 * z]);
  assert.deepEqual(choose(0, ...RING, ...floor), { heading: 0, dy: 1 });
  assert.equal(choose(0, ...HEADINGS.map(({ x, z }): [number, number, number] => [x, 16, z])), undefined);
});

test("it goes up only where nothing is above its own head either", () => {
  assert.deepEqual(choose(1), { heading: 0, dy: 1 });
  assert.deepEqual(choose(1, [1, 18, 0]), { heading: 0, dy: -1 }, "lava beside the block above its head");
});
