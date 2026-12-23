import { fullId, type GameData } from "../game-data.ts";
import { Refusal } from "../refusal.ts";
import { isHardcore, readClocks, readDifficulty, readRules, readWeather } from "../views/settings.ts";
import { compound, Int32, Int8 } from "../world/nbt.ts";
import type { World } from "../world/world.ts";
import type { Reading } from "./reading.ts";

export async function setRule(world: World, data: GameData, name: string, value: boolean | number): Promise<Reading[]> {
  const id = fullId(name);
  const rule = Object.hasOwn(data.rules, id) ? data.rules[id]! : undefined;
  if (rule === undefined) {
    throw new Refusal(`Minecraft ${data.version} has no rule ${id}; the rules view lists them`);
  }
  if (rule.type === "boolean" ? typeof value !== "boolean" : !Number.isInteger(value)) {
    throw new Refusal(`${id} takes ${rule.type === "boolean" ? "true or false" : "a whole number"}, not ${value}`);
  }
  if (typeof value === "number" && (value < rule.least! || value > rule.most!)) {
    throw new Refusal(`${id} takes ${rule.least} to ${rule.most}, not ${value}`);
  }
  const file = await world.required(world.dataPath("game_rules"));
  compound(file.data.data)[id] = typeof value === "boolean" ? new Int8(value ? 1 : 0) : new Int32(value);
  file.touch("data", id);
  return [{ what: `rule ${id}`, read: async (from) => {
    const stored = (await readRules(from))[id] ?? rule.default;
    return rule.type === "boolean" ? stored === 1 || stored === true : stored;
  } }];
}

export async function setTime(world: World, clock: string, ticks: number): Promise<Reading[]> {
  const id = fullId(clock);
  const file = await world.required(world.dataPath("world_clocks"));
  const clocks = compound(file.data.data);
  if (!Object.hasOwn(clocks, id)) {
    throw new Refusal(`${world.name} has no clock ${id}; it has ${Object.keys(clocks).join(", ")}`);
  }
  if (!Number.isSafeInteger(ticks) || ticks < 0) {
    throw new Refusal(`a clock counts whole ticks from 0 up, not ${ticks}`);
  }
  compound(clocks[id]).total_ticks = BigInt(ticks);
  file.touch("data", id, "total_ticks");
  return [{ what: `clock ${id}`, read: async (from) => (await readClocks(from))[id] }];
}

/** Sets what the game's own weather command sets, and in the same way. */
export async function setWeather(world: World, weather: "clear" | "rain" | "thunder", ticks: number): Promise<Reading[]> {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 2 ** 31 - 1) {
    throw new Refusal(`weather lasts 1 to ${2 ** 31 - 1} ticks, not ${ticks}`);
  }
  const file = await world.required(world.dataPath("weather"));
  const isWet = weather !== "clear";
  Object.assign(compound(file.data.data), {
    clear_weather_time: new Int32(isWet ? 0 : ticks),
    rain_time: new Int32(isWet ? ticks : 0),
    thunder_time: new Int32(isWet ? ticks : 0),
    raining: new Int8(isWet ? 1 : 0),
    thundering: new Int8(weather === "thunder" ? 1 : 0),
  });
  file.touch("data");
  return [{ what: "weather", read: readWeather }];
}

export async function setDifficulty(world: World, difficulty: string): Promise<Reading[]> {
  if (isHardcore(world)) {
    throw new Refusal(`${world.name} is a hardcore world, which is always hard`);
  }
  compound(world.settings.difficulty_settings).difficulty = difficulty;
  world.level.touch("Data", "difficulty_settings", "difficulty");
  return [{ what: "difficulty", read: async (from) => readDifficulty(from) }];
}
