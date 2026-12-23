import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { NBTData } from "nbtify";
import type { Config } from "../src/config.ts";
import { GameData } from "../src/game-data.ts";
import { Float32, Int16, Int32, Int8, writeTree, type CompoundTag } from "../src/world/nbt.ts";

export const PLAYER = "00000001-0000-0002-0000-000300000004";
export const OVERWORLD_FOLDER = "dimensions/minecraft/overworld";

/** A few blocks, items and rules, in the form scripts/GameData.java writes. */
export const DATA = GameData.from({
  version: "made-up",
  dataVersion: 5023,
  blocks: {
    "minecraft:air": {},
    "minecraft:stone": {},
    "minecraft:lamp": { properties: { lit: ["true", "false"], facing: ["north", "south"] }, defaults: { lit: "false", facing: "north" } },
    "minecraft:chest": { properties: { facing: ["north", "south"] }, defaults: { facing: "north" }, blockEntity: "minecraft:chest", container: { slots: 27 } },
    "minecraft:sign": { blockEntity: "minecraft:sign" },
  },
  items: { "minecraft:stick": 64, "minecraft:pearl": 16, "minecraft:sword": 1 },
  components: ["minecraft:damage", "minecraft:enchantments", "minecraft:max_stack_size"],
  rules: {
    "minecraft:advance_time": { type: "boolean", default: true },
    "minecraft:random_tick_speed": { type: "integer", default: 3, least: 0, most: 1000 },
  },
  readOnlyCriteria: ["health"],
}, "the made-up data");

const bytesOf = async (data: CompoundTag) => await writeTree(new NBTData<CompoundTag>(data, { rootName: "", endian: "big" }));

const light = () => new Int8Array(2048).fill(0x11);

/** A finished chunk of 32 blocks' height: stone below, air above, with a chest, an unopened chest and a sign. */
export function madeUpChunk(x: number, z: number): CompoundTag {
  const entity = (id: string, at: number, more: CompoundTag): CompoundTag => ({ id, x: new Int32(x * 16 + at), y: new Int32(16), z: new Int32(z * 16), ...more });
  const places = new BigInt64Array(256);
  // Places 1, 2 and 3 of the first row, four bits each.
  places[0] = 0x3110n;
  return {
    DataVersion: new Int32(5023), xPos: new Int32(x), zPos: new Int32(z), yPos: new Int32(0), Status: "minecraft:full", isLightOn: new Int8(1),
    Heightmaps: { WORLD_SURFACE: new BigInt64Array(37) },
    sections: [
      { Y: new Int8(-1), SkyLight: light() },
      { Y: new Int8(0), block_states: { palette: ["minecraft:stone"] }, BlockLight: light() },
      { Y: new Int8(1), block_states: { palette: [{ "": "minecraft:air" }, { "": "minecraft:chest" }, { id: "minecraft:lamp", properties: { lit: "true", facing: "south" } }, { "": "minecraft:sign" }], data: places }, SkyLight: light() },
    ],
    block_entities: [
      entity("minecraft:chest", 1, { Items: [{ Slot: new Int8(2), id: "minecraft:stick", count: new Int32(5) }] }),
      entity("minecraft:chest", 2, { LootTable: "minecraft:chests/village" }),
      entity("minecraft:sign", 3, { text: "hello" }),
    ],
  };
}

export async function madeUpRegion(chunks: CompoundTag[]): Promise<Buffer> {
  const table = Buffer.alloc(8192);
  const parts = [table];
  for (const [at, chunk] of chunks.entries()) {
    const bytes = await bytesOf(chunk);
    const part = Buffer.alloc(Math.ceil((bytes.length + 5) / 4096) * 4096);
    part.writeUInt32BE(bytes.length + 1, 0);
    part[4] = 3;
    bytes.copy(part, 5);
    const index = at;
    table.writeUInt32BE((parts.reduce((sum, { length }) => sum + length, 0) / 4096) * 256 + part.length / 4096, index * 4);
    table.writeUInt32BE(1000 + index, 4096 + index * 4);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const version = { DataVersion: new Int32(5023) };

export async function madeUpFiles(): Promise<Record<string, Buffer>> {
  const values: Record<string, CompoundTag> = {
    "level.dat": { Data: {
      ...version, LevelName: "Made up", Version: { Id: new Int32(5023), Name: "made-up" }, GameType: new Int32(0), Time: 500n, LastPlayed: 0n,
      difficulty_settings: { difficulty: "easy", hardcore: new Int8(0), locked: new Int8(0) },
      spawn: { pos: new Int32Array([0, 16, 0]), dimension: "minecraft:overworld" }, singleplayer_uuid: new Int32Array([1, 2, 3, 4]),
      DataPacks: { Enabled: ["vanilla"], Disabled: [] },
    } },
    "data/minecraft/world_gen_settings.dat": { ...version, data: { seed: -7n, dimensions: { "minecraft:overworld": {}, "minecraft:the_nether": {} } } },
    "data/minecraft/game_rules.dat": { ...version, data: { "minecraft:advance_time": new Int8(1), "minecraft:random_tick_speed": new Int32(3) } },
    "data/minecraft/world_clocks.dat": { ...version, data: { "minecraft:overworld": { total_ticks: 25000n } } },
    "data/minecraft/weather.dat": { ...version, data: { clear_weather_time: new Int32(9), rain_time: new Int32(1), thunder_time: new Int32(1), raining: new Int8(0), thundering: new Int8(0) } },
    "data/minecraft/scoreboard.dat": { ...version, data: {
      Objectives: [{ Name: "quests", DisplayName: "Quests" }, { Name: "hearts", CriteriaName: "health", DisplayName: "Hearts" }],
      PlayerScores: [{ Name: "Steve", Objective: "quests", Score: new Int32(3), Locked: new Int8(1) }, { Name: "Alex", Objective: "quests", Locked: new Int8(1) }],
    } },
    "data/pack/command_storage.dat": { ...version, data: { contents: { progress: { level: 5n, quests: [{ done: new Int8(0) }, { done: new Int8(0) }], "odd name": { "1": new Int8(1), a: new Int8(2) } } } } },
    [`players/data/${PLAYER}.dat`]: {
      ...version, UUID: new Int32Array([1, 2, 3, 4]), Pos: [0.5, 16, 0.5], Rotation: [new Float32(0), new Float32(0)], Motion: [0, -0.1, 0], fall_distance: 2,
      Dimension: "minecraft:overworld", Health: new Float32(20), XpLevel: new Int32(3), XpP: new Float32(0.25), foodLevel: new Int32(20), DeathTime: new Int16(0),
      Inventory: [{ Slot: new Int8(0), id: "minecraft:stick", count: new Int32(6) }, { Slot: new Int8(9), id: "minecraft:sword", count: new Int32(1), components: { "minecraft:damage": new Int32(4) } }],
      EnderItems: [], equipment: { head: { id: "minecraft:sword", count: new Int32(1) } },
    },
  };
  const files: Record<string, Buffer> = {
    [`${OVERWORLD_FOLDER}/region/r.0.0.mca`]: await madeUpRegion([madeUpChunk(0, 0), madeUpChunk(1, 0), { ...madeUpChunk(2, 0), Status: "minecraft:biomes" }]),
    [`${OVERWORLD_FOLDER}/region/r.1.0.mca`]: Buffer.alloc(0),
    [`${OVERWORLD_FOLDER}/poi/r.0.0.mca`]: await madeUpRegion([{ ...version, Sections: { "1": { Valid: new Int8(1), Records: [1, 3].map((x) => ({ type: "minecraft:made_up", pos: new Int32Array([x, 16, 0]), free_tickets: new Int32(0) })) } } }]),
    "datapacks/pack.zip": Buffer.from("not a real pack"),
    "session.lock": Buffer.from("☃"),
  };
  for (const [path, value] of Object.entries(values)) {
    files[path] = gzipSync(await bytesOf(value));
  }
  return files;
}

export interface MadeUp {
  config: Config;
  world: string;
}

/** Writes a made-up world, but for what `change` does to its files, into a folder that goes when the test ends. */
export async function madeUpWorld(t: TestContext, change: (files: Record<string, Buffer>) => void = () => {}): Promise<MadeUp> {
  const folder = mkdtempSync(join(tmpdir(), "save-tools-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const config = { worlds: [join(folder, "saves")], copies: join(folder, "copies"), gameData: join(folder, "game-data.json") };
  const world = join(config.worlds[0]!, "Made up");
  const files = await madeUpFiles();
  change(files);
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(world, path)), { recursive: true });
    writeFileSync(join(world, path), bytes);
  }
  mkdirSync(config.copies, { recursive: true });
  writeFileSync(config.gameData, JSON.stringify(DATA));
  return { config, world };
}

