import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { test, type TestContext } from "node:test";
import { editWorld, listWorlds, type Edit, type EditedWorld } from "../src/copies.ts";
import { parsePath } from "../src/edit/progress.ts";
import { compound, compounds, Int32, numberOf, numbers, readTree, unpackFile, writeTree, type CompoundTag } from "../src/world/nbt.ts";
import { OVERWORLD, World } from "../src/world/world.ts";
import { DATA, madeUpRegion, madeUpChunk, madeUpFiles, madeUpWorld, OVERWORLD_FOLDER, PLAYER, type MadeUp } from "./made-up.ts";

const change = async ({ config, world }: MadeUp, ...edits: Edit[]): Promise<EditedWorld> => await editWorld(config, DATA, world, "Copy", edits);

/** Makes one edit in a made-up world and gives back the old and new value, as read from the world and the copy. */
async function changeOne(t: TestContext, edit: Edit): Promise<[unknown, unknown]> {
  const { changes } = await change(await madeUpWorld(t), edit);
  assert.equal(changes.length, 2);
  assert.deepEqual(changes[1], { what: "the world's name", from: "Made up", to: "Copy" });
  return [changes[0]!.from, changes[0]!.to];
}

const at = (x: number, y: number, z: number) => ({ from: { x, y, z }, to: { x, y, z } });

test("settings change", async (t) => {
  assert.deepEqual(await changeOne(t, { edit: "rule", rule: "advance_time", value: false }), [true, false]);
  assert.deepEqual(await changeOne(t, { edit: "rule", rule: "minecraft:random_tick_speed", value: 9 }), [3, 9]);
  assert.deepEqual(await changeOne(t, { edit: "time", ticks: 13000 }), [25000, 13000]);
  assert.deepEqual(await changeOne(t, { edit: "difficulty", difficulty: "hard" }), ["easy", "hard"]);
  const [, storm] = await changeOne(t, { edit: "weather", weather: "thunder", ticks: 50 });
  assert.deepEqual(storm, { weather: "thunder", clearFor: 0, rainChangesIn: 50, thunderChangesIn: 50 });
});

test("a player changes", async (t) => {
  assert.deepEqual(await changeOne(t, { edit: "player_xp", level: 30 }), [{ level: 3, progress: 0.25 }, { level: 30, progress: 0.25 }]);
  assert.deepEqual(await changeOne(t, { edit: "player_health", health: 4.5 }), [20, 4.5]);
  assert.deepEqual(await changeOne(t, { edit: "player_place", x: 1, y: 2, z: -3.5, dimension: "the_nether", yaw: 45 }), [
    { dimension: OVERWORLD, x: 0.5, y: 16, z: 0.5, yaw: 0, pitch: 0 },
    { dimension: "minecraft:the_nether", x: 1, y: 2, z: -3.5, yaw: 45, pitch: 0 },
  ]);
});

test("a player's slots change", async (t) => {
  const stick = { item: "minecraft:stick", count: 6 };
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "hotbar.0", count: 64 }), [stick, { ...stick, count: 64 }]);
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "hotbar.0", item: null }), [stick, null]);
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "enderchest.26", item: "pearl", count: 16 }), [null, { item: "minecraft:pearl", count: 16 }]);
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "weapon.offhand", item: "sword", components: "{enchantments:{sharpness:5}}" }),
    [null, { item: "minecraft:sword", count: 1, components: "{\"minecraft:enchantments\":{sharpness:5}}" }]);
  const worn = { item: "minecraft:sword", count: 1 };
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "inventory.0", components: null }), [{ ...worn, components: "{\"minecraft:damage\":4}" }, worn]);
  assert.deepEqual(await changeOne(t, { edit: "player_slot", slot: "inventory.0", components: "{damage:4b}" }),
    [{ ...worn, components: "{\"minecraft:damage\":4}" }, { ...worn, components: "{\"minecraft:damage\":4b}" }]);
});

test("a container's slots change, also in a chest without a record of its own", async (t) => {
  assert.deepEqual(await changeOne(t, { edit: "container_slot", x: 1, y: 16, z: 0, slot: 2, item: "pearl", count: 3 }),
    [{ item: "minecraft:stick", count: 5 }, { item: "minecraft:pearl", count: 3 }]);
  const chunk = { ...madeUpChunk(0, 0), block_entities: [] };
  const region = await madeUpRegion([chunk]);
  const made = await madeUpWorld(t, (files) => { files[`${OVERWORLD_FOLDER}/region/r.0.0.mca`] = region; });
  const { changes } = await change(made, { edit: "container_slot", x: 1, y: 16, z: 0, slot: 0, item: "stick" });
  assert.deepEqual(changes[0]!.to, { item: "minecraft:stick", count: 1 });
});

/** A made-up world with one of its files changed. */
async function withFile(t: TestContext, path: string, change: (data: CompoundTag) => void): Promise<MadeUp> {
  const bytes = (await madeUpFiles())[path]!;
  const tree = await readTree(unpackFile(bytes));
  change(tree.data);
  const packed = gzipSync(await writeTree(tree));
  return await madeUpWorld(t, (files) => { files[path] = packed; });
}

test("a player who wears nothing gets something to wear", async (t) => {
  const made = await withFile(t, `players/data/${PLAYER}.dat`, (player) => { delete player.equipment; delete player.EnderItems; });
  const { changes } = await change(made, { edit: "player_slot", slot: "armor.feet", item: "sword" }, { edit: "player_slot", slot: "weapon.offhand", item: "stick" },
    { edit: "player_slot", slot: "enderchest.0", item: "stick" });
  assert.deepEqual(changes.slice(0, 3).map(({ from, to }) => [from, (to as { item: string }).item]), [[null, "minecraft:sword"], [null, "minecraft:stick"], [null, "minecraft:stick"]]);
});

test("a world without scores gets its first", async (t) => {
  const made = await withFile(t, "data/minecraft/scoreboard.dat", (board) => { delete compound(board.data).PlayerScores; });
  const { changes } = await change(made, { edit: "score", objective: "quests", holder: "Sam", value: 2 }, { edit: "score", objective: "quests", holder: "Alex", value: 3 });
  assert.deepEqual(changes.slice(0, 2).map(({ from, to }) => [from, to]), [[null, 2], [null, 3]]);
});

test("scores and storages change", async (t) => {
  assert.deepEqual(await changeOne(t, { edit: "score", objective: "quests", holder: "Alex", value: 7 }), [0, 7]);
  assert.deepEqual(await changeOne(t, { edit: "score", objective: "quests", holder: "Sam", value: -1 }), [null, -1]);
  assert.deepEqual(await changeOne(t, { edit: "score", objective: "quests", holder: "Steve", value: null }), [3, null]);
  assert.deepEqual(await changeOne(t, { edit: "storage", storage: "pack:progress", path: "quests[-1].done", value: "true" }), ["0b", "1b"]);
  assert.deepEqual(await changeOne(t, { edit: "storage", storage: "pack:progress", path: "\"odd name\".new", value: "[1,2]" }), [null, "[1,2]"]);
  assert.deepEqual(await changeOne(t, { edit: "storage", storage: "pack:progress", path: "'level'", value: "[L;5,6]" }), ["5L", "[L;5L,6L]"]);
  assert.deepEqual(await changeOne(t, { edit: "storage", storage: "pack:progress", path: "quests[0]", value: null }), ["[{done:0b},{done:0b}]", "[{done:0b}]"]);
});

test("blocks change, with what they keep beside their state", async (t) => {
  const made = await madeUpWorld(t);
  const answer = await change(made,
    { edit: "blocks", ...at(1, 16, 0), block: "chest[facing=south]" },
    { edit: "blocks", ...at(3, 16, 0), block: "stone" },
    { edit: "blocks", from: { x: 14, y: 14, z: 3 }, to: { x: 17, y: 17, z: 3 }, block: "lamp[lit=true]" },
    { edit: "blocks", ...at(5, 20, 5), block: "chest" });
  assert.deepEqual(answer.changes[2]!.from, { "minecraft:stone": 8, "minecraft:air": 8 });
  assert.deepEqual(answer.changes[2]!.to, { "minecraft:lamp[facing=north,lit=true]": 16 });
  assert.equal(answer.chunksChanged, 4, "three chunks lose their light, and one record of workstations is to be looked at again");
  const copy = await World.open(answer.copy, DATA);
  const chunk = (await copy.lookAtChunk(OVERWORLD, "region", 0, 0))!;
  const records = compounds(chunk.block_entities).map((entity) => [numberOf(entity.x), compounds(entity.Items).length, entity.LootTable ?? null]);
  assert.deepEqual(records, [[1, 1, null], [2, 0, "minecraft:chests/village"], [5, 0, null]], "the turned chest keeps its items and the sign is gone");
  assert.equal(chunk.Heightmaps, undefined);
  const other = (await copy.lookAtChunk(OVERWORLD, "region", 2, 0))!;
  assert.ok(other.Heightmaps, "an untouched chunk keeps its heights");
  for (const lit of [chunk, other]) {
    assert.equal(lit.isLightOn, undefined);
    assert.ok(compounds(lit.sections).every((section) => section.BlockLight === undefined && section.SkyLight === undefined));
  }
  assert.deepEqual(readdirSync(made.config.copies), ["Copy"]);
  const points = compound((await copy.lookAtChunk(OVERWORLD, "poi", 0, 0))!.Sections);
  assert.equal(numberOf((points["1"] as CompoundTag).Valid), 0);
  const kept = compounds((points["1"] as CompoundTag).Records).map((record) => numbers(record.pos).join());
  assert.deepEqual(kept, ["1,16,0"], "the turned chest's place stays on record, the replaced sign's doesn't");
});

test("a block with every property at its default is stored by its name alone", async (t) => {
  const { copy } = await change(await madeUpWorld(t), { edit: "blocks", from: { x: 0, y: 0, z: 0 }, to: { x: 15, y: 15, z: 15 }, block: "lamp" });
  const chunk = (await (await World.open(copy, DATA)).lookAtChunk(OVERWORLD, "region", 0, 0))!;
  assert.deepEqual(compound(compounds(chunk.sections)[1]!.block_states).palette, ["minecraft:stone", "minecraft:lamp"]);
});

test("everything else in the copy is as it was, and the world too", async (t) => {
  const made = await madeUpWorld(t);
  const read = (folder: string) => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name)).map((path) => [path.slice(folder.length + 1).replaceAll("\\", "/"), readFileSync(path).toString("base64")]));
  const before = read(made.world);
  const answer = await change(made, { edit: "blocks", ...at(4, 16, 0), block: "stone" }, { edit: "time", ticks: 1 });
  assert.deepEqual(read(made.world), before);
  const after = read(answer.copy);
  const changed = ["data/minecraft/world_clocks.dat", `${OVERWORLD_FOLDER}/poi/r.0.0.mca`, `${OVERWORLD_FOLDER}/region/r.0.0.mca`, "level.dat"];
  assert.deepEqual([...answer.filesChanged].sort(), changed.sort());
  assert.deepEqual(Object.keys(before).filter((path) => before[path] !== after[path]).sort(), [...changed, "session.lock"].sort());
  assert.deepEqual(listWorlds(made.config).map(({ isCopy, isOpenInGame }) => [isCopy, isOpenInGame]), [[false, false], [true, false]]);
});

const REFUSED: [string, RegExp, ...Edit[]][] = [
  ["an unknown rule", /no rule minecraft:nope/, { edit: "rule", rule: "nope", value: true }],
  ["a rule of the other kind", /takes true or false/, { edit: "rule", rule: "advance_time", value: 1 }],
  ["a rule beyond its bounds", /takes 0 to 1000/, { edit: "rule", rule: "random_tick_speed", value: 1001 }],
  ["an unknown clock", /no clock minecraft:mars/, { edit: "time", clock: "mars", ticks: 1 }],
  ["half a tick", /whole ticks/, { edit: "time", ticks: 1.5 }],
  ["an unknown item", /no item minecraft:nope/, { edit: "player_slot", slot: "hotbar.1", item: "nope" }],
  ["too many of an item", /1 to 16 of minecraft:pearl/, { edit: "player_slot", slot: "hotbar.1", item: "pearl", count: 17 }],
  ["an unknown component", /no component minecraft:nope/, { edit: "player_slot", slot: "hotbar.1", item: "pearl", components: "{nope:1}" }],
  ["components that don't parse", /ends too early/, { edit: "player_slot", slot: "hotbar.1", item: "pearl", components: "{damage:" }],
  ["a number too large for its kind", /300 is too large/, { edit: "player_slot", slot: "hotbar.1", item: "pearl", components: "{damage:300b}" }],
  ["an unknown slot", /no slot hotbar\.9/, { edit: "player_slot", slot: "hotbar.9", item: "stick" }],
  ["a count for an empty slot", /the slot is empty/, { edit: "player_slot", slot: "hotbar.1", count: 2 }],
  ["an unknown player", /has no player nobody/, { edit: "player_health", player: "nobody", health: 1 }],
  ["more health than there is", /at most 20/, { edit: "player_health", health: 21 }],
  ["a whole level of progress", /up to but not 1/, { edit: "player_xp", progress: 1 }],
  ["an unknown dimension", /no dimension minecraft:mars/, { edit: "player_place", x: 0, y: 0, z: 0, dimension: "mars" }],
  ["a block without slots", /has no slots/, { edit: "container_slot", x: 0, y: 0, z: 0, slot: 0, item: "stick" }],
  ["a slot a chest doesn't have", /slots 0 to 26/, { edit: "container_slot", x: 1, y: 16, z: 0, slot: 27, item: "stick" }],
  ["a chest nobody opened", /hasn't been opened yet/, { edit: "container_slot", x: 2, y: 16, z: 0, slot: 0, item: "stick" }],
  ["an unknown objective", /no objective nope/, { edit: "score", objective: "nope", holder: "Steve", value: 1 }],
  ["an objective the game writes", /which the game writes over/, { edit: "score", objective: "hearts", holder: "Steve", value: 1 }],
  ["taking away a score that isn't there", /has no score/, { edit: "score", objective: "quests", holder: "Sam", value: null }],
  ["an unknown storage", /no storage pack:nope/, { edit: "storage", storage: "pack:nope", path: "a", value: "1" }],
  ["a storage whose name leads elsewhere", /isn't the name of a storage/, { edit: "storage", storage: "../../Other/data/pack:progress", path: "a", value: "1" }],
  ["a storage named by dots", /isn't the name of a storage/, { edit: "storage", storage: "..:progress", path: "a", value: "1" }],
  ["a path to nothing", /has nothing at/, { edit: "storage", storage: "pack:progress", path: "quests[5].done", value: "1b" }],
  ["another kind of value in a list", /is of another/, { edit: "storage", storage: "pack:progress", path: "quests[0]", value: "1b" }],
  ["two values at once", /goes wrong at ,x:2/, { edit: "storage", storage: "pack:progress", path: "level", value: "1,x:2" }],
  ["an unknown block", /no block minecraft:nope/, { edit: "blocks", ...at(0, 0, 0), block: "nope" }],
  ["an unknown property", /no property lit/, { edit: "blocks", ...at(0, 0, 0), block: "stone[lit=true]" }],
  ["an unknown value of a property", /is one of true, false/, { edit: "blocks", ...at(0, 0, 0), block: "lamp[lit=maybe]" }],
  ["a chunk that isn't finished", /hasn't made the chunk/, { edit: "blocks", ...at(32, 0, 0), block: "stone" }],
  ["a chunk that isn't there", /hasn't made the chunk/, { edit: "blocks", ...at(600, 0, 0), block: "stone" }],
  ["blocks above the world", /above or below/, { edit: "blocks", from: { x: 0, y: 31, z: 0 }, to: { x: 0, y: 32, z: 0 }, block: "stone" }],
  ["an area of too many chunks", /take at most 1024/, { edit: "blocks", from: { x: -30_000_000, y: 0, z: -30_000_000 }, to: { x: 30_000_000, y: 0, z: 30_000_000 }, block: "stone" }],
  ["what already is so", /already is that way/, { edit: "rule", rule: "advance_time", value: true }],
  ["edits that undo each other", /already is that way/, { edit: "time", ticks: 5 }, { edit: "time", ticks: 25000 }],
];

for (const [name, why, ...edits] of REFUSED) {
  test(`${name} is refused and leaves no copy`, async (t) => {
    const made = await madeUpWorld(t);
    await assert.rejects(change(made, ...edits), why);
    assert.deepEqual(readdirSync(made.config.copies), []);
  });
}

test("a copy is never written over a folder that is there, and needs a name Windows takes", async (t) => {
  const { config, world } = await madeUpWorld(t);
  mkdirSync(join(config.copies, "There"));
  const edit: Edit[] = [{ edit: "time", ticks: 1 }];
  await assert.rejects(editWorld(config, DATA, world, "There", edit), /already is a There/);
  for (const name of ["", "a/b", "..", "a:b", "nul", "dot."]) {
    await assert.rejects(editWorld(config, DATA, world, name, edit), /can't be the name/);
  }
  await assert.rejects(editWorld(config, DATA, join(world, ".."), "Other", edit), /there is no world/);
  assert.equal(existsSync(join(config.copies, "Other")), false);
});

test("a world of another version is only read", async (t) => {
  const { config, world } = await madeUpWorld(t);
  const older = Object.assign(Object.create(DATA), { dataVersion: 1, version: "older" });
  await assert.rejects(editWorld(config, older, world, "Copy", [{ edit: "time", ticks: 1 }]), /only older worlds are edited/);
});

test("what an older version stored in an updated world isn't edited", async (t) => {
  const older = await withFile(t, `players/data/${PLAYER}.dat`, (player) => { player.DataVersion = new Int32(5000); });
  await assert.rejects(change(older, { edit: "player_health", health: 1 }), /as another Minecraft version stored it/);
  const region = await madeUpRegion([{ ...madeUpChunk(0, 0), DataVersion: new Int32(5000) }, madeUpChunk(1, 0)]);
  const made = await madeUpWorld(t, (files) => { files[`${OVERWORLD_FOLDER}/region/r.0.0.mca`] = region; });
  await assert.rejects(change(made, { edit: "blocks", ...at(4, 0, 0), block: "lamp" }), /as another Minecraft version stored it/);
  assert.equal((await change(made, { edit: "blocks", ...at(20, 0, 0), block: "lamp" })).changes.length, 2);
});

test("a copy that a stop left halfway isn't listed", async (t) => {
  const { config } = await madeUpWorld(t, (files) => { files["../../copies/.unfinished-x/level.dat"] = files["level.dat"]!; });
  assert.equal(listWorlds(config).length, 1);
});

test("a world with a link out of it isn't copied", async (t) => {
  const made = await madeUpWorld(t);
  symlinkSync(made.config.copies, join(made.world, "elsewhere"), "junction");
  await assert.rejects(change(made, { edit: "time", ticks: 1 }), /is a link to somewhere else/);
  assert.deepEqual(readdirSync(made.config.copies), []);
});

test("a path is split as commands split it", () => {
  assert.deepEqual(parsePath("a.b[2][-1].\"c d\".e"), ["a", "b", 2, -1, "c d", "e"]);
  assert.deepEqual(parsePath("\"a\\\"b\""), ["a\"b"]);
  for (const path of ["", "a..b", "a[x]", "a b", ".a"]) {
    assert.throws(() => parsePath(path), Error, path);
  }
});
