import { compound, flag, numberOf, plain, text, type CompoundTag } from "../world/nbt.ts";
import type { World } from "../world/world.ts";

const DAY = 24000;
const OLDER_DIFFICULTIES = ["peaceful", "easy", "normal", "hard"];

export interface Weather {
  weather: "clear" | "rain" | "thunder";
  /** Ticks until the game may change it, as it counts them. */
  clearFor: number;
  rainChangesIn: number;
  thunderChangesIn: number;
}

async function dataOf(world: World, name: string): Promise<CompoundTag> {
  return compound((await world.file(world.dataPath(name)))?.data.data);
}

export async function readRules(world: World): Promise<Record<string, unknown>> {
  return plain(world.isCurrentLayout ? await dataOf(world, "game_rules") : compound(world.settings.GameRules)) as Record<string, unknown>;
}

export async function readClocks(world: World): Promise<Record<string, number>> {
  if (!world.isCurrentLayout) {
    return { "minecraft:overworld": numberOf(world.settings.DayTime) ?? 0 };
  }
  const clocks = await dataOf(world, "world_clocks");
  return Object.fromEntries(Object.entries(clocks).map(([clock, state]) => [clock, numberOf(compound(state).total_ticks) ?? 0]));
}

export async function readWeather(world: World): Promise<Weather> {
  const { settings } = world;
  const [raining, thundering, clear, rain, thunder] = world.isCurrentLayout
    ? await dataOf(world, "weather").then((data) => [data.raining, data.thundering, data.clear_weather_time, data.rain_time, data.thunder_time])
    : [settings.raining, settings.thundering, settings.clearWeatherTime, settings.rainTime, settings.thunderTime];
  return {
    weather: !flag(raining) ? "clear" : flag(thundering) ? "thunder" : "rain",
    clearFor: numberOf(clear) ?? 0,
    rainChangesIn: numberOf(rain) ?? 0,
    thunderChangesIn: numberOf(thunder) ?? 0,
  };
}

export function readDifficulty(world: World): string | undefined {
  const { settings } = world;
  return text(compound(settings.difficulty_settings).difficulty) ?? OLDER_DIFFICULTIES[numberOf(settings.Difficulty) ?? -1];
}

export function isHardcore(world: World): boolean {
  return flag(compound(world.settings.difficulty_settings).hardcore) || flag(world.settings.hardcore);
}

export async function readSettings(world: World): Promise<unknown> {
  const { settings } = world;
  const clocks = await readClocks(world);
  return {
    world: world.folder,
    name: text(settings.LevelName),
    version: world.version,
    dataVersion: world.dataVersion,
    canBeEdited: world.isCurrentLayout,
    lastPlayed: new Date(numberOf(settings.LastPlayed) ?? 0).toISOString(),
    seed: String((await world.generation()).seed ?? ""),
    gameMode: ["survival", "creative", "adventure", "spectator"][numberOf(settings.GameType) ?? -1],
    hardcore: isHardcore(world),
    commandsAllowed: flag(settings.allowCommands),
    difficulty: readDifficulty(world),
    spawn: plain(settings.spawn) ?? { pos: [settings.SpawnX, settings.SpawnY, settings.SpawnZ].map(plain) },
    ticksPlayed: numberOf(settings.Time),
    clocks: Object.fromEntries(Object.entries(clocks).map(([clock, ticks]) => [clock, { ticks, day: Math.floor(ticks / DAY), timeOfDay: ticks % DAY }])),
    weather: await readWeather(world),
    rules: await readRules(world),
    dataPacks: plain(settings.DataPacks),
    dimensions: await world.dimensions(),
    owner: world.owner,
    players: world.players,
  };
}
