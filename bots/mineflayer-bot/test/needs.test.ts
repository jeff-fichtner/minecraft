import assert from "node:assert/strict";
import { test } from "node:test";
import { nextTask, stoneTools } from "../src/needs.ts";

const carrying = (items: Record<string, number>) => nextTask((name) => items[name] ?? 0);

test("an empty inventory starts with wood", () => {
  assert.equal(carrying({}), "wood");
  assert.equal(carrying({ oak_log: 6 }), "wood");
});

test("enough wood of any kind becomes a wooden pickaxe", () => {
  assert.equal(carrying({ oak_log: 7 }), "wooden pickaxe");
  assert.equal(carrying({ oak_log: 3, birch_planks: 16 }), "wooden pickaxe");
  assert.equal(carrying({ spruce_log: 6, crafting_table: 1 }), "wooden pickaxe");
});

test("a wooden pickaxe leads to stone, and stone to stone tools", () => {
  assert.equal(carrying({ wooden_pickaxe: 1, oak_planks: 20 }), "stone");
  assert.equal(carrying({ wooden_pickaxe: 1, oak_planks: 20, cobblestone: 24 }), "stone tools");
  assert.equal(carrying({ wooden_pickaxe: 1, cobblestone: 24 }), "wood", "no wood is left for the handles");
});

test("when every pickaxe is worn out, a new one comes from the stone and wood at hand", () => {
  assert.equal(carrying({ cobblestone: 64, crafting_table: 1, stick: 2 }), "stone tools");
  assert.equal(carrying({ cobblestone: 64, crafting_table: 1 }), "wood");
});

test("planks of two kinds don't make a recipe that takes one kind", () => {
  const nearly = { cobblestone: 64, crafting_table: 1 };
  assert.equal(carrying({ ...nearly, oak_planks: 1, birch_planks: 1 }), "wood");
  assert.equal(carrying({ ...nearly, oak_planks: 2 }), "stone tools");
  assert.equal(carrying({ cobblestone: 64, oak_planks: 5 }), "wood", "a table and sticks take 6");
  assert.equal(carrying({ raw_iron: 3, furnace: 1, oak_planks: 1, birch_planks: 1 }), "wood");
});

test("only the stone tools that are missing are made", () => {
  assert.deepEqual(stoneTools(() => 0), ["stone_pickaxe", "stone_pickaxe", "stone_sword", "furnace"]);
  assert.deepEqual(stoneTools((name) => name === "stone_pickaxe" ? 0 : 1), ["stone_pickaxe", "stone_pickaxe"]);
});

test("a stone pickaxe leads to iron, a furnace and an iron pickaxe", () => {
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 2 }), "iron ore");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3, coal: 1, furnace: 1 }), "smelt");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3, coal: 1 }), "wood", "no furnace, and no wood for the table to make one at");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3 }), "wood", "nothing to burn");
  assert.equal(carrying({ raw_iron: 3, furnace: 1, oak_planks: 2 }), "smelt", "the last pickaxe broke, the furnace is there");
  assert.equal(carrying({ iron_ingot: 3, crafting_table: 1, stick: 2 }), "iron pickaxe");
  assert.equal(carrying({ iron_ingot: 3, crafting_table: 1 }), "wood");
  assert.equal(carrying({ iron_pickaxe: 1 }), "done");
});
