import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Vec3 } from "vec3";
import { correctLight, correctOres } from "../src/world.ts";

const require = createRequire(import.meta.url);

test("ores and obsidian are dug at the pickaxe's speed", () => {
  const registry = require("prismarine-registry")("26.1.2");
  correctOres(registry);
  const Block = require("prismarine-block")(registry);
  const seconds = (block: string, tool: string) =>
    Block.fromStateId(registry.blocksByName[block].defaultState, 0).digTime(registry.itemsByName[tool].id, false, false, false) / 1000;
  assert.equal(seconds("obsidian", "diamond_pickaxe"), 9.4);
  assert.equal(seconds("iron_ore", "stone_pickaxe"), 1.15);
  assert.equal(seconds("deepslate_diamond_ore", "iron_pickaxe"), 1.15);
  assert.equal(seconds("stone", "iron_pickaxe"), 0.4);
});

test("the light of each block is its own", () => {
  const registry = require("prismarine-registry")("26.1.2");
  const Chunk = require("prismarine-chunk")(registry);
  const chunk = new Chunk({ minY: 0, worldHeight: 16 });
  // Two blocks share a byte, the first in its lower half. The section below the world comes first.
  const section = Array.from({ length: 2048 }, () => 0);
  section[0] = 0xf3;
  section[9] = 0x05;
  const light = { skyLight: [section], blockLight: [] };
  correctLight(light);
  chunk.loadParsedLight(light.skyLight, light.blockLight, [[0, 2]], [[0, 0]], [[0, 0]], [[0, 0]]);
  const lit = Array.from({ length: 16 * 16 }, (_, i) => new Vec3(i % 16, 0, Math.floor(i / 16)))
    .map((at) => [at.x, at.z, chunk.getSkyLight(at)]).filter(([, , level]) => level !== 0);
  assert.deepEqual(lit, [[0, 0, 3], [1, 0, 15], [2, 1, 5]]);
});
