import assert from "node:assert/strict";
import { test } from "node:test";
import { Vec3 } from "vec3";
import { swimUp } from "../src/swim.ts";

/** Where a swimmer can go from a place, with water up to a height and a bank to the east that is as high as it. */
function movesFrom(from: Vec3, water: number, bank: number): string[] {
  const moves = {
    getBlock(at: Vec3, dx: number, dy: number, dz: number) {
      const place = at.offset(dx, dy, dz);
      const physical = place.x >= 1 && place.y <= bank;
      return { physical, liquid: !physical && place.y <= water, safe: !physical, height: physical ? place.y + 1 : place.y };
    },
    getNeighbors: () => [] as { hash: string }[],
  };
  swimUp(moves as never);
  return (moves.getNeighbors as (node: unknown) => { hash: string }[])({ x: from.x, y: from.y, z: from.z, remainingBlocks: 0 }).map(({ hash }) => hash);
}

test("a swimmer rises to the top of the water, and from there gets onto a bank one block higher", () => {
  assert.deepEqual(movesFrom(new Vec3(0, 5, 0), 8, 8), ["0,6,0"]);
  assert.deepEqual(movesFrom(new Vec3(0, 8, 0), 8, 8), ["1,9,0"]);
  assert.deepEqual(movesFrom(new Vec3(0, 8, 0), 8, 9), [], "a bank two blocks higher");
  assert.deepEqual(movesFrom(new Vec3(0, 9, 0), 8, 9), [], "above the water");
});
