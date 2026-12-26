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

/** The planks of each kind of wood the player has or can saw. A recipe takes planks of one kind. */
const planksByKind = (carried: Carried) => LOGS.map((log, kind) => carried(PLANKS[kind]!) + 4 * carried(log));
export const planksIn = (carried: Carried) => planksByKind(carried).reduce((sum, planks) => sum + planks, 0);
/** Whether the player has or can saw so many planks of one kind. */
export const canSaw = (carried: Carried, planks: number) => planksByKind(carried).some((have) => have >= planks);
export const stoneIn = (carried: Carried) => Math.max(...STONES.map(carried));

/** Whether the wood is enough for all of these crafts, given by the planks each takes. */
function affords(carried: Carried, crafts: number[]): boolean {
  const left = planksByKind(carried);
  return crafts.toSorted((one, other) => other - one).every((planks) => {
    const kind = left.findIndex((have) => have >= planks);
    if (kind >= 0) {
      left[kind]! -= planks;
    }
    return kind >= 0;
  });
}

const TABLE = 4;
const WOODEN_PICKAXE = 3;
const STICKS = 2;
const FUEL = 2;
const forTable = (carried: Carried) => carried("crafting_table") > 0 ? [] : [TABLE];
const forSticks = (carried: Carried) => carried("stick") >= 2 ? [] : [STICKS];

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
  const hasStonePickaxe = carried("stone_pickaxe") > 0;
  const canMakeATool = affords(carried, [...forTable(carried), ...forSticks(carried)]);
  if (carried("iron_ingot") >= ORES) {
    return canMakeATool ? "iron pickaxe" : "wood";
  }
  if (carried("iron_ingot") + carried("raw_iron") >= ORES && (hasStonePickaxe || carried("furnace") > 0)) {
    const forFire = carried("coal") > 0 ? [] : [FUEL];
    const forFurnace = carried("furnace") > 0 ? [] : forTable(carried);
    return affords(carried, [...forFire, ...forFurnace]) ? "smelt" : "wood";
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
  const forTheTrip = [...forTable(carried), WOODEN_PICKAXE, STICKS, STICKS, STICKS, STICKS, FUEL];
  const hasTable = carried("crafting_table") > 0;
  return planksIn(carried) + (hasTable ? TABLE : 0) >= PLANKS_FOR_THE_TRIP && affords(carried, forTheTrip) ? "wooden pickaxe" : "wood";
}
