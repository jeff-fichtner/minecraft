import assert from "node:assert/strict";
import { test } from "node:test";
import { Vec3 } from "vec3";
import { Ways } from "../src/ways.ts";

const walked = (...places: [number, number, number][]) => {
  const ways = new Ways();
  places.forEach(([x, y, z]) => ways.add(new Vec3(x, y, z)));
  return ways;
};

test("it finds back the way it came, without the detours", () => {
  const ways = walked([0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 0, 2], [1, 0, 1], [1, 0, 0], [2, 0, 0], [3, 0, 0]);
  assert.deepEqual(ways.between(new Vec3(3, 0, 0), new Vec3(0, 0, 0))?.map(({ x }) => x), [3, 2, 1, 0]);
});

test("a leap from one place to another is no way", () => {
  const ways = walked([0, 0, 0], [1, 0, 0], [50, 0, 0], [51, 0, 0]);
  assert.equal(ways.between(new Vec3(51, 0, 0), new Vec3(0, 0, 0)), undefined);
  assert.deepEqual(ways.nearest(new Vec3(40, 0, 0)), new Vec3(50, 0, 0));
});

test("a place reached again after a leap joins the ways", () => {
  const ways = walked([0, 0, 0], [1, 0, 0], [2, 0, 0], [50, 0, 0], [1, 0, 0], [1, 0, 1]);
  assert.equal(ways.between(new Vec3(1, 0, 1), new Vec3(2, 0, 0))?.length, 3);
});

test("where no way leads to a place it knows how to get near", () => {
  const ways = walked([0, 0, 0], [1, 0, 0], [2, 0, 0], [3, -9, 0]);
  assert.deepEqual(ways.towards(new Vec3(0, 0, 0), new Vec3(3, -9, 0))?.at(-1), new Vec3(2, 0, 0));
});

test("somebody who isn't on the ways to a place gets onto them above ground", () => {
  const ways = walked([0, 9, 0], [1, 8, 0], [2, 7, 0], [3, 6, 0], [4, 5, 0], [50, 9, 0], [8, 9, 0]);
  assert.deepEqual(ways.entranceTo(new Vec3(4, 4, 0), new Vec3(8, 9, 0)), new Vec3(0, 9, 0));
});
