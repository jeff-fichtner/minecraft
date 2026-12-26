/** How many of an item the player carries, by its name. */
export type Carried = (name: string) => number;

export type Task = "wood" | "wooden pickaxe" | "stone" | "stone tools" | "iron ore" | "smelt" | "iron pickaxe" | "done";

export const LOGS = [
  "oak_log", "birch_log", "spruce_log", "jungle_log", "acacia_log", "dark_oak_log", "mangrove_log", "cherry_log", "pale_oak_log",
];
export const PLANKS = LOGS.map((log) => log.replace("_log", "_planks"));
/** Stones a furnace and stone tools can be made of. */
export const STONES = ["cobblestone", "cobbled_deepslate", "blackstone"];

/** Wood for a table, the tools down to iron with spares, and the fuel to smelt three ores. */
export const PLANKS_FOR_THE_TRIP = 28;
/** Two pickaxes, a sword and a furnace, with some stone left to plug holes with. */
export const STONE_FOR_THE_TOOLS = 24;
export const ORES = 3;

const total = (carried: Carried, names: string[]) => names.reduce((sum, name) => sum + carried(name), 0);
export const planksIn = (carried: Carried) => total(carried, PLANKS) + 4 * total(carried, LOGS);
export const stoneIn = (carried: Carried) => Math.max(...STONES.map(carried));
export const sticksIn = (carried: Carried) => carried("stick") + 2 * planksIn(carried);

/** The stone tools still missing for the way to iron. */
export function stoneTools(carried: Carried): string[] {
  const pickaxes = Array.from({ length: Math.max(0, 2 - carried("stone_pickaxe")) }, () => "stone_pickaxe");
  return [...pickaxes, ...["stone_sword", "furnace"].filter((name) => carried(name) === 0)];
}

/** What to do next, from what the player carries alone, so that a death or a failed step needs no plan of its own. */
export function nextTask(carried: Carried): Task {
  if (carried("iron_pickaxe") > 0) {
    return "done";
  }
  const hasTable = carried("crafting_table") > 0;
  const hasStonePickaxe = carried("stone_pickaxe") > 0;
  const canMakeATool = sticksIn(carried) >= 2 && (hasTable || planksIn(carried) >= 5);
  if (carried("iron_ingot") >= ORES) {
    return canMakeATool ? "iron pickaxe" : "wood";
  }
  if (carried("iron_ingot") + carried("raw_iron") >= ORES && (hasStonePickaxe || carried("furnace") > 0)) {
    return carried("coal") > 0 || planksIn(carried) >= 2 ? "smelt" : "wood";
  }
  if (hasStonePickaxe) {
    return "iron ore";
  }
  if (stoneIn(carried) >= STONE_FOR_THE_TOOLS) {
    return canMakeATool ? "stone tools" : "wood";
  }
  if (carried("wooden_pickaxe") > 0) {
    return "stone";
  }
  return planksIn(carried) + (hasTable ? 4 : 0) >= PLANKS_FOR_THE_TRIP ? "wooden pickaxe" : "wood";
}
