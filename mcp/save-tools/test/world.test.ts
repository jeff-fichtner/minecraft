import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { Refusal } from "../src/refusal.ts";
import { readArea, readHolders } from "../src/views/blocks.ts";
import { readPlayers } from "../src/views/players.ts";
import { readScores, readStorages } from "../src/views/progress.ts";
import { readSettings } from "../src/views/settings.ts";
import { areaOf } from "../src/world/area.ts";
import { differences } from "../src/world/compare.ts";
import { Int32, Int8, readTree, unpackFile, writeTree, type CompoundTag, type Tag } from "../src/world/nbt.ts";
import { Region } from "../src/world/region.ts";
import { comesBack } from "../src/world/unchanged.ts";
import { OVERWORLD, World } from "../src/world/world.ts";
import { DATA, madeUpChunk, madeUpFiles, madeUpRegion, madeUpWorld, PLAYER } from "./made-up.ts";

const noFile = () => assert.fail("no chunk lies outside");

test("a region comes back with every chunk, its bytes and its time", async () => {
  const region = new Region(await madeUpRegion([madeUpChunk(0, 0), madeUpChunk(1, 0)]), "r", noFile);
  const first = region.bytes(0)!;
  region.set(0, first);
  const again = new Region(region.toFile(), "r", noFile);
  assert.deepEqual(again.indexes, [0, 1]);
  assert.deepEqual(again.bytes(0), first);
  assert.deepEqual(again.stored(1), region.stored(1));
  assert.equal(again.stored(0)!.time, 1000);
});

test("a damaged region is refused by its name", async () => {
  const file = await madeUpRegion([madeUpChunk(0, 0)]);
  assert.throws(() => new Region(file.subarray(0, 8192 + 100), "r.0.0.mca", noFile), /r\.0\.0\.mca is damaged/);
  assert.throws(() => new Region(file.subarray(0, 100), "r.0.0.mca", noFile), Refusal);
});

test("a chunk packed in an unknown way is refused, and one outside the region is only read", async () => {
  const file = await madeUpRegion([madeUpChunk(0, 0)]);
  const inside = new Region(file, "r", noFile).bytes(0)!;
  file[8192 + 4] = 4;
  assert.throws(() => new Region(file, "r", noFile).bytes(0), /kind 4/);
  file[8192 + 4] = 0x83;
  const outside = new Region(file, "r", () => inside);
  assert.deepEqual(outside.bytes(0), inside);
  assert.throws(() => outside.set(0, inside), /over 1 MB/);
});

test("names in another order are the same contents, and a lost one isn't", async () => {
  const bytes = unpackFile((await madeUpFiles())["data/pack/command_storage.dat"]!);
  const tree = await readTree(bytes);
  assert.equal(await comesBack(tree, bytes), "same bytes");
  // Written as a, then 1; read, whole numbers come first.
  const swapped = Buffer.from(bytes);
  const [one, a] = [swapped.indexOf(Buffer.from([1, 0, 1, 0x31, 1])), swapped.indexOf(Buffer.from([1, 0, 1, 0x61, 2]))];
  assert.equal(a, one + 5);
  swapped.set(bytes.subarray(a, a + 5), one);
  swapped.set(bytes.subarray(one, one + 5), a);
  assert.equal(await comesBack(await readTree(swapped), swapped), "same contents");
  delete tree.data.DataVersion;
  assert.equal(await comesBack(tree, bytes), "different");
});

test("differences are named by what tells entries apart", () => {
  const slot = (at: number, count: number): Tag => ({ Slot: new Int8(at), count: new Int32(count) });
  const find = (a: Tag, b: Tag) => [...differences(a, b)].map((path) => path.join("/"));
  assert.deepEqual(find([slot(0, 1), slot(1, 1)], [slot(1, 1), slot(0, 1)]), []);
  assert.deepEqual(find([slot(0, 1), slot(1, 1)], [slot(1, 2)]), ["Slot0", "Slot1/count"]);
  assert.deepEqual(find({ a: new Int8(1) }, { a: new Int32(1) }), ["a"]);
  assert.deepEqual(find([1, 2], [1, 3]), ["1"]);
});

test("an overview shows what the world is set to", async (t) => {
  const { world } = await madeUpWorld(t);
  const settings = await readSettings(await World.open(world, DATA)) as Record<string, unknown>;
  assert.equal(settings.seed, "-7");
  assert.equal(settings.difficulty, "easy");
  assert.equal(settings.owner, PLAYER);
  assert.deepEqual(settings.clocks, { "minecraft:overworld": { ticks: 25000, day: 1, timeOfDay: 1000 } });
  assert.deepEqual(settings.weather, { weather: "clear", clearFor: 9, rainChangesIn: 1, thunderChangesIn: 1 });
  assert.deepEqual(settings.dimensions, ["minecraft:overworld", "minecraft:the_nether"]);
});

test("a player shows place, health, XP and slots by the game's names", async (t) => {
  const { world } = await madeUpWorld(t);
  const [player] = await readPlayers(await World.open(world, DATA)) as Record<string, unknown>[];
  assert.deepEqual(player!.place, { dimension: OVERWORLD, x: 0.5, y: 16, z: 0.5, yaw: 0, pitch: 0 });
  assert.deepEqual([player!.health, player!.mostHealth, player!.xp], [20, 20, { level: 3, progress: 0.25 }]);
  assert.deepEqual(player!.slots, {
    "hotbar.0": { item: "minecraft:stick", count: 6 },
    "inventory.0": { item: "minecraft:sword", count: 1, components: "{\"minecraft:damage\":4}" },
    "armor.head": { item: "minecraft:sword", count: 1 },
  });
});

test("holders show what they hold, and an unopened chest its loot table", async (t) => {
  const { world } = await madeUpWorld(t);
  const holders = await readHolders(await World.open(world, DATA), OVERWORLD, areaOf({ x: 0, y: 0, z: 0 }, { x: 15, y: 31, z: 15 }));
  assert.deepEqual(holders, [
    { kind: "minecraft:chest", dimension: OVERWORLD, x: 1, y: 16, z: 0, slots: { 2: { item: "minecraft:stick", count: 5 } } },
    { kind: "minecraft:chest", dimension: OVERWORLD, x: 2, y: 16, z: 0, unopened: "minecraft:chests/village", slots: {} },
  ]);
});

test("an area counts blocks with the properties their stored form leaves out", async (t) => {
  const { world } = await madeUpWorld(t);
  const area = areaOf({ x: 47, y: 16, z: 0 }, { x: 0, y: 15, z: 0 });
  const read = await readArea(await World.open(world, DATA), OVERWORLD, area, "lit=true", 1) as Record<string, unknown>;
  assert.deepEqual(read.blocks, { "minecraft:stone": 32, "minecraft:air": 26, "minecraft:chest[facing=north]": 4, "minecraft:sign": 2 });
  assert.deepEqual(read.found, []);
  await assert.rejects(readArea(await World.open(world, DATA), OVERWORLD, areaOf({ x: -30_000_000, y: 0, z: -30_000_000 }, { x: 30_000_000, y: 0, z: 30_000_000 }), undefined, 1), /take at most 1024/);
  assert.equal((read.blockEntities as unknown[]).length, 1);
  assert.equal(read.blockEntitiesLeftOut, 5);
  assert.equal(read.chunksNotMadeYet, 1);
});

test("scores that are 0 are shown, and storages keep the kind of each number", async (t) => {
  const { world } = await madeUpWorld(t);
  const opened = await World.open(world, DATA);
  const [quests] = await readScores(opened, "quests", undefined) as { scores: unknown }[];
  assert.deepEqual(quests!.scores, { Steve: 3, Alex: 0 });
  assert.deepEqual(await readStorages(opened), { "pack:progress": "{level:5L,quests:[{done:0b},{done:0b}],\"odd name\":{\"1\":1b,a:2b}}" });
});

test("a folder without level.dat is no world", async (t) => {
  const { config } = await madeUpWorld(t);
  await assert.rejects(World.open(config.copies, DATA), /no level\.dat/);
  await assert.rejects(World.open(join(config.copies, "none"), DATA), Refusal);
});

test("a world from before 1.21.7 is refused", async (t) => {
  const level = await readTree(unpackFile((await madeUpFiles())["level.dat"]!));
  (level.data.Data as CompoundTag).DataVersion = new Int32(4437);
  const packed = gzipSync(await writeTree(level));
  const { world } = await madeUpWorld(t, (files) => { files["level.dat"] = packed; });
  await assert.rejects(World.open(world, DATA), /worlds from before 1\.21\.7/);
});
