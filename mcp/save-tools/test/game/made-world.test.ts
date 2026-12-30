import assert from "node:assert/strict";
import { test } from "node:test";
import { blockIndex } from "../../src/world/blocks.ts";
import { openWorld } from "../../src/copies.ts";
import { readDifficulty } from "../../src/views/settings.ts";
import { compounds, flag, numberOf, type CompoundTag } from "../../src/world/nbt.ts";
import { World } from "../../src/world/world.ts";
import { configFor, editCopy, gameData, makeFolder, visit, VISITOR } from "./proof.ts";
import { worldListShows } from "./server.ts";
import { visitorId } from "./visitor.ts";

const PLAYER = visitorId(VISITOR);
const FLOOR = -60;

async function blockLight(world: World, x: number, y: number, z: number): Promise<number> {
  const chunk = (await world.lookAtChunk("minecraft:overworld", "region", x >> 4, z >> 4))!;
  assert.ok(flag(chunk.isLightOn), `chunk of ${x}, ${z} is lit`);
  const light = compounds(chunk.sections).find((section: CompoundTag) => numberOf(section.Y) === y >> 4)?.BlockLight as Int8Array | undefined;
  const index = blockIndex(x, y, z);
  return light === undefined ? 0 : ((light[index >> 1]! & 0xff) >> ((index & 1) * 4)) & 15;
}

test("each edit is what the game reads in the copy", async (t) => {
  const { folder, remove } = makeFolder("made");
  t.after(remove);
  const first = await visit(folder, undefined, undefined, async (say) => {
    for (const command of [
      "forceload add 0 0 79 79", "difficulty normal",
      `setblock 5 ${FLOOR} 5 chest`, `item replace block 5 ${FLOOR} 5 container.3 with diamond 5`,
      `setblock 7 ${FLOOR} 5 furnace`, `setblock 9 ${FLOOR} 5 lectern`, `setblock 3 ${FLOOR} 12 lectern`, `setblock 11 ${FLOOR} 5 barrel{LootTable:"minecraft:chests/simple_dungeon"}`,
      `setblock 31 ${FLOOR + 1} 40 glowstone`, `setblock 13 ${FLOOR} 5 chest`, `item replace block 13 ${FLOOR} 5 container.0 with stick 3`,
      "scoreboard objectives add quests dummy", "scoreboard players set Steve quests 3", "scoreboard players set Alex quests 9",
      "data modify storage pack:progress quests set value [{name:\"first\",done:0b},{name:\"second\",done:0b}]", "data modify storage pack:progress level set value 5L",
      `give ${VISITOR} bread 6`, `xp set ${VISITOR} 3 levels`,
    ]) {
      assert.doesNotMatch(await say(command), /HERE|No (entity|player)|Failed/, command);
    }
  });
  const base = first.world;
  assert.equal(readDifficulty(await World.open(base, gameData())), "normal");
  const config = configFor(folder, base.slice(0, -"/world".length));

  const edited = await editCopy(config, base, "Edited", [
    { edit: "rule", rule: "advance_time", value: false },
    { edit: "rule", rule: "advance_weather", value: false },
    { edit: "rule", rule: "natural_health_regeneration", value: false },
    { edit: "rule", rule: "random_tick_speed", value: 7 },
    { edit: "time", ticks: 61000 },
    { edit: "weather", weather: "thunder", ticks: 9000 },
    { edit: "difficulty", difficulty: "hard" },
    { edit: "player_slot", player: PLAYER, slot: "hotbar.0", count: 17 },
    { edit: "player_slot", player: PLAYER, slot: "inventory.26", item: "diamond_sword", components: "{enchantments:{sharpness:5},damage:12}" },
    { edit: "player_slot", player: PLAYER, slot: "armor.head", item: "golden_helmet" },
    { edit: "player_slot", player: PLAYER, slot: "weapon.offhand", item: "shield" },
    { edit: "player_slot", player: PLAYER, slot: "enderchest.4", item: "ender_pearl", count: 16 },
    { edit: "player_xp", player: PLAYER, level: 21, progress: 0.5 },
    { edit: "player_health", player: PLAYER, health: 7.5 },
    { edit: "player_place", player: PLAYER, x: 40.5, y: FLOOR, z: 40.5, yaw: 90, pitch: 10 },
    { edit: "container_slot", x: 5, y: FLOOR, z: 5, slot: 3, count: 64 },
    { edit: "container_slot", x: 5, y: FLOOR, z: 5, slot: 26, item: "emerald", count: 2 },
    { edit: "container_slot", x: 7, y: FLOOR, z: 5, slot: 1, item: "coal", count: 8 },
    { edit: "score", objective: "quests", holder: "Steve", value: 40 },
    { edit: "score", objective: "quests", holder: "Sam", value: -2 },
    { edit: "score", objective: "quests", holder: "Alex", value: null },
    { edit: "storage", storage: "pack:progress", path: "quests[1].done", value: "1b" },
    { edit: "storage", storage: "pack:progress", path: "level", value: "9L" },
    { edit: "blocks", from: { x: 31, y: FLOOR + 1, z: 40 }, to: { x: 31, y: FLOOR + 1, z: 40 }, block: "air" },
    { edit: "blocks", from: { x: 9, y: FLOOR, z: 5 }, to: { x: 9, y: FLOOR, z: 5 }, block: "stone" },
    { edit: "blocks", from: { x: 3, y: FLOOR, z: 12 }, to: { x: 3, y: FLOOR, z: 12 }, block: "composter" },
    { edit: "blocks", from: { x: 13, y: FLOOR, z: 5 }, to: { x: 13, y: FLOOR, z: 5 }, block: "gold_block" },
    { edit: "blocks", from: { x: 60, y: FLOOR, z: 60 }, to: { x: 60, y: FLOOR, z: 60 }, block: "lectern[facing=east]" },
    { edit: "blocks", from: { x: 20, y: FLOOR + 10, z: 10 }, to: { x: 34, y: FLOOR + 20, z: 18 }, block: "oak_stairs[facing=west,half=top]" },
    { edit: "blocks", from: { x: 47, y: FLOOR + 1, z: 24 }, to: { x: 47, y: FLOOR + 1, z: 24 }, block: "glowstone" },
    { edit: "blocks", from: { x: 50, y: FLOOR, z: 50 }, to: { x: 50, y: FLOOR, z: 50 }, block: "hopper" },
    { edit: "container_slot", x: 50, y: FLOOR, z: 50, slot: 4, item: "redstone", count: 33 },
  ]);
  t.diagnostic(`${edited.changes.length} values, ${edited.chunksChanged} chunks, ${edited.filesChanged.length} files changed`);

  assert.equal(worldListShows(folder, edited.copy), "Edited | hard");
  const last = await visit(folder, edited.copy, undefined, async (say, server) => {
    await assert.rejects(World.open(server.world, gameData()), /has world open/);
    const expect = async (command: string, said: RegExp) => assert.match(await say(command), said, command);
    await expect("gamerule random_tick_speed", /set to 7$/m);
    await expect("time query time", /is at 61000 tick/);
    await expect("execute if predicate {type:\"minecraft:weather_check\",raining:true,thundering:true}", /Test passed/);
    await expect(`data get entity ${VISITOR} Health`, /: 7\.5f$/m);
    await expect(`data get entity ${VISITOR} XpLevel`, /: 21$/m);
    await expect(`data get entity ${VISITOR} XpP`, /: 0\.5f$/m);
    await expect(`data get entity ${VISITOR} Pos`, /\[40\.5d, -60\.0d, 40\.5d\]/);
    await expect(`data get entity ${VISITOR} Rotation`, /\[90\.0f, 10\.0f\]/);
    await expect(`execute if items entity ${VISITOR} hotbar.0 bread[count=17]`, /Test passed/);
    await expect(`execute if items entity ${VISITOR} inventory.26 diamond_sword[damage=12,enchantments={sharpness:5}]`, /Test passed/);
    await expect(`execute if items entity ${VISITOR} armor.head golden_helmet`, /Test passed/);
    await expect(`execute if items entity ${VISITOR} weapon.offhand shield`, /Test passed/);
    await expect(`execute if items entity ${VISITOR} enderchest.4 ender_pearl[count=16]`, /Test passed/);
    await expect(`execute if items block 5 ${FLOOR} 5 container.3 diamond[count=64]`, /Test passed/);
    await expect(`execute if items block 5 ${FLOOR} 5 container.26 emerald[count=2]`, /Test passed/);
    await expect(`execute if items block 7 ${FLOOR} 5 container.1 coal[count=8]`, /Test passed/);
    await expect(`execute if items block 50 ${FLOOR} 50 container.4 redstone[count=33]`, /Test passed/);
    await expect("scoreboard players get Steve quests", /has 40 /);
    await expect("scoreboard players get Sam quests", /has -2 /);
    await expect("scoreboard players get Alex quests", /none is set/);
    await expect("data get storage pack:progress quests[1].done", /: 1b$/m);
    await expect("data get storage pack:progress quests[0].done", /: 0b$/m);
    await expect("data get storage pack:progress level", /: 9L$/m);
    await expect(`execute if block 13 ${FLOOR} 5 gold_block`, /Test passed/);
    await expect(`data get block 13 ${FLOOR} 5`, /not a block entity/);
    await expect(`execute if block 60 ${FLOOR} 60 lectern[facing=east]`, /Test passed/);
    await expect(`fill 20 ${FLOOR + 10} 10 34 ${FLOOR + 20} 18 air replace oak_stairs[facing=west,half=top]`, /filled 1485 block/);
    // Workstations: the ones taken away are forgotten, the new ones known, and one that replaces another is known as what it is.
    await expect(`execute positioned 9 ${FLOOR} 5 run locate poi minecraft:librarian`, /\[60, ~, 60\]/);
    await expect(`execute positioned 9 ${FLOOR} 5 run locate poi minecraft:farmer`, /\[3, ~, 12\]/);
    // Heights: the glowstone is the highest block in its column.
    await expect("execute positioned 47 0 24 positioned over world_surface if block ~ ~-1 ~ glowstone", /Test passed/);
    await expect("execute positioned 31 0 40 positioned over world_surface if block ~ ~-1 ~ grass_block", /Test passed/);
  });

  const played = await World.open(last.world, gameData());
  for (const [x, y, z] of [[46, FLOOR + 1, 24], [48, FLOOR + 1, 24], [55, FLOOR + 2, 26], [47, FLOOR + 1, 34], [36, FLOOR + 1, 24]] as const) {
    const steps = Math.abs(x - 47) + Math.abs(y - FLOOR - 1) + Math.abs(z - 24);
    assert.equal(await blockLight(played, x, y, z), 15 - steps, `light ${steps} blocks from the new lamp`);
  }
  for (const [x, z] of [[30, 40], [32, 40], [36, 42]] as const) {
    assert.equal(await blockLight(played, x, FLOOR + 1, z), 0, "no light is left where the old lamp shone");
  }
  const untouched = await openWorld(config, gameData(), base);
  assert.equal(await blockLight(untouched, 32, FLOOR + 1, 40), 14, "the old lamp still shines in the world itself");

  const inNether = await editCopy(config, base, "In the Nether", [
    { edit: "weather", weather: "clear", ticks: 50000 },
    { edit: "difficulty", difficulty: "peaceful" },
    { edit: "player_place", player: PLAYER, dimension: "minecraft:the_nether", x: 8.5, y: 100, z: 8.5 },
    { edit: "blocks", dimension: "minecraft:overworld", from: { x: 0, y: FLOOR - 1, z: 0 }, to: { x: 15, y: FLOOR - 1, z: 15 }, block: "water" },
  ]);
  assert.equal(worldListShows(folder, inNether.copy), "In the Nether | peaceful");
  await visit(folder, inNether.copy, undefined, async (say) => {
    assert.match(await say(`data get entity ${VISITOR} Dimension`), /minecraft:the_nether/);
    assert.match(await say(`data get entity ${VISITOR} Pos`), /\[8\.5d, [\d.]+d, 8\.5d\]/);
    assert.match(await say("execute if predicate {type:\"minecraft:weather_check\",raining:false,thundering:false}"), /Test passed/);
    assert.match(await say(`fill 0 ${FLOOR - 1} 0 15 ${FLOOR - 1} 15 stone replace water`), /filled 256 block/);
  });
});
