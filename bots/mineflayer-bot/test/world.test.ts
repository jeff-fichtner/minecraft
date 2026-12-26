import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { correctOres } from "../src/world.ts";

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
