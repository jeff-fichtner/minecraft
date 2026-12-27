import assert from "node:assert/strict";
import { test } from "node:test";
import { gearToMake, ironWanted, nextTask, type Standing, stoneTools } from "../src/needs.ts";

const carrying = (items: Record<string, number>, standing: Partial<Standing> = {}) =>
  nextTask({ carried: (name) => items[name] ?? 0, isInNether: false, wasInNether: false, hasPortal: false, obsidianPlaced: 0, ...standing });

test("an empty inventory starts with wood", () => {
  assert.equal(carrying({}), "wood");
  assert.equal(carrying({ oak_log: 17 }), "wood");
});

test("enough wood of any kind becomes a wooden pickaxe", () => {
  assert.equal(carrying({ oak_log: 18 }), "wooden pickaxe");
  assert.equal(carrying({ oak_log: 14, birch_planks: 16 }), "wooden pickaxe");
  assert.equal(carrying({ spruce_log: 17, crafting_table: 1 }), "wooden pickaxe");
});

test("a wooden pickaxe leads to stone, and stone to stone tools", () => {
  assert.equal(carrying({ wooden_pickaxe: 1, oak_planks: 20 }), "stone");
  assert.equal(carrying({ wooden_pickaxe: 1, oak_planks: 20, cobblestone: 28 }), "stone tools");
  assert.equal(carrying({ wooden_pickaxe: 1, cobblestone: 28 }), "wood", "no wood is left for the handles");
});

test("when every pickaxe is worn out, a new one comes from the stone and wood at hand", () => {
  assert.equal(carrying({ cobblestone: 64, crafting_table: 1, stick: 2 }), "stone tools");
  assert.equal(carrying({ cobblestone: 64, crafting_table: 1 }), "wood");
});

test("without any pickaxe, one of stone comes before smelting", () => {
  const rest = { furnace: 2, coal: 2, raw_iron: 3, cobblestone: 64, crafting_table: 1 };
  assert.equal(carrying(rest), "wood");
  assert.equal(carrying({ ...rest, oak_planks: 2 }), "stone tools");
});

test("planks of two kinds don't make a recipe that takes one kind", () => {
  const nearly = { cobblestone: 64, crafting_table: 1 };
  assert.equal(carrying({ ...nearly, oak_planks: 1, birch_planks: 1 }), "wood");
  assert.equal(carrying({ ...nearly, oak_planks: 2 }), "stone tools");
  assert.equal(carrying({ cobblestone: 64, oak_planks: 5 }), "wood", "a table and sticks take 6");
  assert.equal(carrying({ raw_iron: 3, furnace: 1, oak_planks: 1, birch_planks: 1 }), "wood");
});

test("only the stone tools that are missing are made", () => {
  assert.deepEqual(stoneTools(() => 0), ["stone_pickaxe", "stone_pickaxe", "stone_pickaxe", "stone_sword", "furnace"]);
  assert.deepEqual(stoneTools(() => 1), ["stone_pickaxe", "stone_pickaxe"]);
});

test("a stone pickaxe leads to iron, a furnace and an iron pickaxe", () => {
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 2 }), "iron ore");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3, coal: 1, furnace: 1 }), "smelt");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3, coal: 1 }), "wood", "no furnace, and no wood for the table to make one at");
  assert.equal(carrying({ stone_pickaxe: 1, raw_iron: 3 }), "wood", "nothing to burn");
  assert.equal(carrying({ raw_iron: 3, furnace: 1, oak_planks: 2 }), "smelt", "the last pickaxe broke, the furnace is there");
  assert.equal(carrying({ iron_ingot: 3, crafting_table: 1, stick: 2 }), "iron pickaxe");
  assert.equal(carrying({ iron_ingot: 3, crafting_table: 1 }), "wood");
});

const DUG = { iron_pickaxe: 1, stone_pickaxe: 1, crafting_table: 1, furnace: 1, coal: 9, oak_log: 4 };
const DRESSED = { shield: 1, bucket: 2, iron_chestplate: 1, iron_leggings: 1, iron_helmet: 1, iron_boots: 1 };

test("an iron pickaxe leads to more iron, smelted in two rounds", () => {
  assert.equal(ironWanted((name) => (DUG as Record<string, number>)[name] ?? 0), 32);
  assert.equal(carrying(DUG), "iron ore");
  assert.equal(carrying({ ...DUG, raw_iron: 15 }), "iron ore");
  assert.equal(carrying({ ...DUG, raw_iron: 16 }), "smelt");
  assert.equal(carrying({ ...DUG, iron_ingot: 16 }), "iron gear");
  assert.equal(carrying({ ...DUG, shield: 1, bucket: 1, iron_chestplate: 1, iron_ingot: 4, raw_iron: 15 }), "iron ore");
  assert.equal(carrying({ ...DUG, shield: 1, bucket: 1, iron_chestplate: 1, iron_ingot: 4, raw_iron: 16 }), "smelt");
});

test("the most useful gear is made first, and nothing cheaper instead of it", () => {
  const made = (items: Record<string, number>) => gearToMake((name) => items[name] ?? 0);
  assert.deepEqual(made({ ...DUG, iron_ingot: 16 }), ["shield", "bucket", "iron_chestplate"]);
  assert.deepEqual(made({ ...DUG, iron_ingot: 32 }), ["shield", "bucket", "iron_chestplate", "iron_leggings", "iron_helmet", "iron_boots", "bucket"]);
  assert.deepEqual(made({ ...DUG, ...DRESSED, water_bucket: 1, bucket: 1, iron_ingot: 1, flint: 1 }), ["flint_and_steel"]);
  assert.deepEqual(made({ crafting_table: 1, iron_ingot: 4 }), ["bucket"], "no wood for a shield");
});

test("in iron it goes for diamonds, and new stone pickaxes do the digging", () => {
  assert.equal(carrying({ ...DUG, ...DRESSED, iron_ingot: 1 }), "diamonds");
  assert.equal(carrying({ ...DUG, ...DRESSED, iron_ingot: 1, stone_pickaxe: 0, cobbled_deepslate: 64 }), "stone tools");
  assert.equal(carrying({ ...DUG, ...DRESSED, iron_ingot: 1, diamond: 3 }), "diamond pickaxe");
});

const READY = { ...DRESSED, diamond_pickaxe: 1, crafting_table: 1, iron_ingot: 1 };

test("a diamond pickaxe leads to flint, water, obsidian and a portal", () => {
  assert.equal(carrying(READY), "flint");
  assert.equal(carrying({ ...READY, flint: 1 }), "iron gear");
  assert.equal(carrying({ ...READY, flint_and_steel: 1 }), "water");
  assert.equal(carrying({ ...READY, flint_and_steel: 1, bucket: 1, water_bucket: 1 }), "obsidian");
  assert.equal(carrying({ ...READY, flint_and_steel: 1, bucket: 1, water_bucket: 1, obsidian: 10 }), "portal");
  assert.equal(carrying({ ...READY, flint_and_steel: 1, bucket: 1, water_bucket: 1, obsidian: 4 }, { obsidianPlaced: 6 }), "portal");
});

test("through the portal, out of it, and back with something from there", () => {
  assert.equal(carrying(READY, { hasPortal: true }), "into the Nether");
  assert.equal(carrying(READY, { hasPortal: true, isInNether: true }), "look around the Nether");
  assert.equal(carrying({ netherrack: 1 }, { hasPortal: true, isInNether: true }), "out of the Nether");
  assert.equal(carrying({ soul_soil: 1 }, { hasPortal: true, isInNether: true }), "out of the Nether");
  assert.equal(carrying({ netherrack: 1 }, { hasPortal: true, wasInNether: true }), "done");
  assert.equal(carrying({ netherrack: 1 }, { hasPortal: true }), "into the Nether", "netherrack from a ruined portal");
});

test("nobody goes to look around the Nether without a pickaxe", () => {
  assert.equal(carrying({}, { hasPortal: true }), "wood");
  assert.equal(carrying({}, { hasPortal: true, isInNether: true }), "out of the Nether");
  assert.equal(carrying({ wooden_pickaxe: 1 }, { hasPortal: true }), "into the Nether");
});
