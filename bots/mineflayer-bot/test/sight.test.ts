import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { Bot } from "mineflayer";
import { Vec3 } from "vec3";
import { aimsAt, seenBlocks, sees } from "../src/sight.ts";

const require = createRequire(import.meta.url);
const registry = require("prismarine-registry")("26.1.2");
const Chunk = require("prismarine-chunk")(registry);
const World = require("prismarine-world")(registry);

/** A player who stands in an empty chunk with the given blocks, all of it equally light. */
function standing(blocks: Record<string, Vec3[]>, light: number, dimension = "overworld"): Bot {
  const chunk = new Chunk();
  for (let x = 0; x < 16; x += 1) {
    for (let y = 0; y < 16; y += 1) {
      for (let z = 0; z < 16; z += 1) {
        chunk.setSkyLight(new Vec3(x, y, z), light);
      }
    }
  }
  const at = Object.entries(blocks).flatMap(([name, places]) => places.map((place) => ({ id: registry.blocksByName[name].id, name, place })));
  for (const { name, place } of at) {
    chunk.setBlockStateId(place, registry.blocksByName[name].defaultState);
  }
  const world = new World(null).sync;
  world.setColumn(0, 0, chunk);
  return {
    registry, world,
    game: { dimension },
    entity: { position: new Vec3(8.5, 1, 8.5) },
    blockAt: (place: Vec3) => world.getBlock(place),
    findBlocks: ({ matching }: { matching: number[] }) => at.filter(({ id }) => matching.includes(id)).map(({ place }) => place),
  } as unknown as Bot;
}

const ORE = new Vec3(12, 2, 8);

test("a block in the open is seen", () => {
  const bot = standing({ iron_ore: [ORE] }, 15);
  assert.ok(sees(bot, ORE));
  assert.deepEqual(seenBlocks(bot, ["iron_ore"], 16, 5), [ORE]);
});

test("a block with stone on every side isn't seen, though the world knows it", () => {
  const around = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => ORE.offset(x!, y!, z!));
  assert.ok(!sees(standing({ iron_ore: [ORE], stone: around }, 15), ORE));
});

/** Everything between the player and the ore. */
const wall = Array.from({ length: 256 }, (_, i) => new Vec3(10, Math.floor(i / 16), i % 16));

test("a block in the open behind a wall isn't seen", () => {
  const bot = standing({ iron_ore: [ORE], stone: wall }, 15);
  assert.ok(!sees(bot, ORE));
  assert.deepEqual(seenBlocks(bot, ["iron_ore"], 16, 5), []);
});

test("in the dark only what is close is seen", () => {
  const far = new Vec3(15, 2, 8);
  assert.ok(sees(standing({ iron_ore: [ORE] }, 0), ORE));
  assert.ok(!sees(standing({ iron_ore: [far] }, 0), far));
  assert.ok(sees(standing({ iron_ore: [far] }, 15), far));
});

test("in the Nether it is never too dark to see far", () => {
  const far = new Vec3(15, 2, 8);
  assert.ok(sees(standing({ iron_ore: [far] }, 0, "the_nether"), far));
});

test("nothing is seen through lava, but it is through water", () => {
  assert.ok(!sees(standing({ iron_ore: [ORE], lava: wall }, 15), ORE));
  assert.ok(sees(standing({ iron_ore: [ORE], water: wall }, 15), ORE));
});

test("a block is placed only against a side the crosshair gets to", () => {
  const floor = new Vec3(8, 0, 8);
  const bot = standing({ stone: [floor] }, 15);
  assert.ok(aimsAt(bot, floor, new Vec3(0, 1, 0)));
  assert.ok(!aimsAt(bot, floor, new Vec3(1, 0, 0)), "the far side of the block underfoot");
  bot.entity.position = new Vec3(9.25, 1, 8.5);
  assert.ok(aimsAt(bot, floor, new Vec3(1, 0, 0)), "leaning over its edge");
});
