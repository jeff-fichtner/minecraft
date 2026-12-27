/** How many of an item the player carries or wears, by its name. */
export type Carried = (name: string) => number;

export interface Standing {
  carried: Carried;
  /** Whether the player is in the Nether now. */
  isInNether: boolean;
  /** Whether it has been there. Netherrack alone doesn't say so: it lies around ruined portals in the overworld too. */
  wasInNether: boolean;
  /** Whether it knows a way into the Nether that it made. */
  hasPortal: boolean;
  /** Obsidian in a frame it is building. */
  obsidianPlaced: number;
}

export type Task =
  | "wood" | "wooden pickaxe" | "stone" | "stone tools" | "iron ore" | "smelt" | "iron pickaxe"
  | "iron gear" | "diamonds" | "diamond pickaxe" | "flint" | "water" | "obsidian" | "portal"
  | "into the Nether" | "look around the Nether" | "out of the Nether" | "done";

export const LOGS = [
  "oak_log", "birch_log", "spruce_log", "jungle_log", "acacia_log", "dark_oak_log", "mangrove_log", "cherry_log", "pale_oak_log",
];
export const PLANKS = LOGS.map((log) => log.replace("_log", "_planks"));
/** Stones a furnace and stone tools can be made of. */
export const STONES = ["cobblestone", "cobbled_deepslate", "blackstone"];

/** Wood for a table, the handles of every pickaxe down to the diamonds, a shield, and some fuel. */
export const PLANKS_FOR_THE_TRIP = 48;
/** Stone pickaxes, a sword and a furnace, with some stone left to plug holes with. */
export const STONE_FOR_THE_TOOLS = 28;
const STONE_PICKAXES = 3;
export const ORES = 3;
export const DIAMONDS = 3;
/** A portal's frame without its corners. */
export const OBSIDIAN = 10;
/** Iron smelted at a time for the gear, so that the first pieces are worn while the rest is looked for. */
const IRON_AT_A_TIME = 16;
/** What the player brings along from the Nether. */
export const NETHER_ROCK = ["netherrack", "basalt", "blackstone", "soul_sand", "soul_soil"];

/** The iron things to make after the pickaxe, the most useful first, with the ingots each takes. */
export const GEAR: { name: string; iron: number; count?: number; needs?: string }[] = [
  { name: "shield", iron: 1 },
  { name: "bucket", iron: 3 },
  { name: "iron_chestplate", iron: 8 },
  { name: "iron_leggings", iron: 7 },
  { name: "iron_helmet", iron: 5 },
  { name: "iron_boots", iron: 4 },
  { name: "bucket", iron: 3, count: 2 },
  { name: "flint_and_steel", iron: 1, needs: "flint" },
];
const BUCKETS = ["bucket", "water_bucket", "lava_bucket"];

/** The planks of each kind of wood the player has or can saw. A recipe takes planks of one kind. */
const planksByKind = (carried: Carried) => LOGS.map((log, kind) => carried(PLANKS[kind]!) + 4 * carried(log));
export const planksIn = (carried: Carried) => planksByKind(carried).reduce((sum, planks) => sum + planks, 0);
/** Whether the player has or can saw so many planks of one kind. */
export const canSaw = (carried: Carried, planks: number) => planksByKind(carried).some((have) => have >= planks);
export const stoneIn = (carried: Carried) => Math.max(...STONES.map(carried));
export const ironIn = (carried: Carried) => carried("iron_ingot") + carried("raw_iron");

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
const SHIELD = 6;
const forTable = (carried: Carried) => carried("crafting_table") > 0 ? [] : [TABLE];
const forSticks = (carried: Carried) => carried("stick") >= 2 ? [] : [STICKS];
const canMakeATool = (carried: Carried) => affords(carried, [...forTable(carried), ...forSticks(carried)]);

/** The stone tools still missing for the way down. */
export function stoneTools(carried: Carried): string[] {
  const pickaxes = Array.from({ length: Math.max(0, STONE_PICKAXES - carried("stone_pickaxe")) }, () => "stone_pickaxe");
  return [...pickaxes, ...["stone_sword", "furnace"].filter((name) => carried(name) === 0)];
}

/** The iron things still missing, the most useful first. */
export function missingGear(carried: Carried): typeof GEAR {
  const buckets = BUCKETS.reduce((sum, name) => sum + carried(name), 0);
  return GEAR.filter(({ name, count = 1 }) => (name === "bucket" ? buckets : carried(name)) < count);
}

/** The gear that can be made now, one after the other, from the ingots and wood at hand. */
export function gearToMake(carried: Carried): string[] {
  const made: string[] = [];
  let ingots = carried("iron_ingot");
  const missing = missingGear(carried);
  for (const { name, iron, needs } of missing) {
    const hasTheRest = (needs === undefined || carried(needs) > 0) && (name !== "shield" || affords(carried, [...forTable(carried), SHIELD]));
    if (hasTheRest && iron <= ingots) {
      made.push(name);
      ingots -= iron;
    } else if (hasTheRest) {
      break;
    }
  }
  return made;
}

/** The iron all the missing gear takes. */
const ironForGear = (carried: Carried) => missingGear(carried).reduce((sum, { iron }) => sum + iron, 0);

/** The iron still to be found: for a pickaxe, unless there is one or a better one, and for the gear. */
export function ironWanted(carried: Carried): number {
  const forPickaxe = carried("iron_pickaxe") + carried("diamond_pickaxe") > 0 ? 0 : ORES;
  return Math.max(0, forPickaxe + ironForGear(carried) - ironIn(carried));
}

/** The way from an empty inventory to an iron pickaxe. */
function untilIronPickaxe(carried: Carried): Task {
  const hasStonePickaxe = carried("stone_pickaxe") > 0;
  if (carried("iron_ingot") >= ORES) {
    return canMakeATool(carried) ? "iron pickaxe" : "wood";
  }
  const hasStone = stoneIn(carried) >= STONE_FOR_THE_TOOLS;
  const hasPickaxe = hasStonePickaxe || carried("wooden_pickaxe") > 0;
  // Without a pickaxe there is no room for a furnace in the rock. One of stone comes first where there is stone for it.
  if (ironIn(carried) >= ORES && (hasStonePickaxe || carried("furnace") > 0) && (hasPickaxe || !hasStone)) {
    return smeltOrWood(carried);
  }
  if (hasStonePickaxe) {
    return "iron ore";
  }
  if (hasStone) {
    return canMakeATool(carried) ? "stone tools" : "wood";
  }
  if (carried("wooden_pickaxe") > 0) {
    return "stone";
  }
  const forTheTrip = [...forTable(carried), WOODEN_PICKAXE, STICKS, STICKS, STICKS, STICKS, FUEL];
  const hasTable = carried("crafting_table") > 0;
  return planksIn(carried) + (hasTable ? TABLE : 0) >= PLANKS_FOR_THE_TRIP && affords(carried, forTheTrip) ? "wooden pickaxe" : "wood";
}

export const hasNetherRock = (carried: Carried) => NETHER_ROCK.some((name) => carried(name) > 0);

function smeltOrWood(carried: Carried): Task {
  const forFire = carried("coal") > 0 ? [] : [FUEL];
  const forFurnace = carried("furnace") > 0 ? [] : forTable(carried);
  return affords(carried, [...forFire, ...forFurnace]) ? "smelt" : "wood";
}

/** The iron gear, or nothing when all is there that iron alone makes. */
function untilGear(carried: Carried): Task | undefined {
  if (gearToMake(carried).length > 0) {
    return affords(carried, forTable(carried)) ? "iron gear" : "wood";
  }
  const wanted = ironForGear(carried);
  if (ironIn(carried) < wanted && ironIn(carried) - carried("iron_ingot") < IRON_AT_A_TIME) {
    return "iron ore";
  }
  return carried("iron_ingot") < wanted ? smeltOrWood(carried) : undefined;
}

const PICKAXES = ["wooden_pickaxe", "stone_pickaxe", "iron_pickaxe", "diamond_pickaxe"];

/**
 * What to do next, from what the player carries and where it stands, so that a death or a failed step needs no plan of its
 * own.
 */
export function nextTask({ carried, isInNether, wasInNether, hasPortal, obsidianPlaced }: Standing): Task {
  const hasProof = hasNetherRock(carried);
  // Without a pickaxe there is nothing to take along from there.
  const canGetProof = PICKAXES.some((name) => carried(name) > 0);
  if (isInNether) {
    return hasProof || !canGetProof ? "out of the Nether" : "look around the Nether";
  }
  if (wasInNether && hasProof) {
    return "done";
  }
  if (hasPortal && (hasProof || canGetProof)) {
    return "into the Nether";
  }
  const hasDiamondPickaxe = carried("diamond_pickaxe") > 0;
  if (carried("iron_pickaxe") === 0 && !hasDiamondPickaxe) {
    return carried("diamond") >= DIAMONDS && canMakeATool(carried) ? "diamond pickaxe" : untilIronPickaxe(carried);
  }
  // The iron pickaxe is for diamonds. Stone ones, made from what lies around, do the digging on the way.
  if (!hasDiamondPickaxe && carried("stone_pickaxe") === 0 && stoneIn(carried) >= STONE_FOR_THE_TOOLS && canMakeATool(carried)) {
    return "stone tools";
  }
  const forGear = untilGear(carried);
  if (forGear !== undefined) {
    return forGear;
  }
  if (!hasDiamondPickaxe) {
    return carried("diamond") < DIAMONDS ? "diamonds" : canMakeATool(carried) ? "diamond pickaxe" : "wood";
  }
  if (carried("flint_and_steel") === 0) {
    return "flint";
  }
  if (carried("obsidian") + obsidianPlaced >= OBSIDIAN) {
    return "portal";
  }
  return carried("water_bucket") === 0 ? "water" : "obsidian";
}
