import { Refusal } from "../refusal.ts";
import { readItem } from "../items.ts";
import { compound, compounds, numberOf, numbers, plain, text, type CompoundTag } from "../world/nbt.ts";
import type { Tree, World } from "../world/world.ts";

/** Where in a player's file a slot is kept. */
export type SlotPlace = { list: "Inventory" | "EnderItems"; slot: number } | { equipment: string };

const EQUIPMENT: Record<string, string> = {
  "armor.head": "head", "armor.chest": "chest", "armor.legs": "legs", "armor.feet": "feet", "weapon.offhand": "offhand",
};
const HOTBAR = 9;
const INVENTORY = 27;

/** The game's own names for a player's slots, as its item command takes them. */
export function slotPlace(slot: string): SlotPlace {
  if (Object.hasOwn(EQUIPMENT, slot)) {
    return { equipment: EQUIPMENT[slot]! };
  }
  const parts = /^(hotbar|inventory|enderchest)\.(\d{1,2})$/.exec(slot);
  const number = Number(parts?.[2]);
  if (parts?.[1] === "hotbar" && number < HOTBAR) {
    return { list: "Inventory", slot: number };
  }
  if (parts?.[1] === "inventory" && number < INVENTORY) {
    return { list: "Inventory", slot: HOTBAR + number };
  }
  if (parts?.[1] === "enderchest" && number < INVENTORY) {
    return { list: "EnderItems", slot: number };
  }
  throw new Refusal(`a player has no slot ${slot}; there are hotbar.0 to 8, inventory.0 to 26, enderchest.0 to 26, ${Object.keys(EQUIPMENT).join(", ")}`);
}

export function slotName(place: SlotPlace): string {
  if ("equipment" in place) {
    return Object.keys(EQUIPMENT).find((name) => EQUIPMENT[name] === place.equipment) ?? place.equipment;
  }
  if (place.list === "EnderItems") {
    return `enderchest.${place.slot}`;
  }
  return place.slot < HOTBAR ? `hotbar.${place.slot}` : `inventory.${place.slot - HOTBAR}`;
}

export function stackIn(player: CompoundTag, place: SlotPlace): CompoundTag | undefined {
  if ("equipment" in place) {
    const stack = compound(player.equipment)[place.equipment];
    return stack === undefined ? undefined : compound(stack);
  }
  return compounds(player[place.list]).find((stack) => numberOf(stack.Slot) === place.slot);
}

/** The most health a player has, from what their file says of it. */
export function mostHealth(player: CompoundTag): number {
  const attribute = compounds(player.attributes).find((entry) => entry.id === "minecraft:max_health") ?? {};
  const modifiers = compounds(attribute.modifiers).map((entry) => ({ how: entry.operation, amount: numberOf(entry.amount) ?? 0 }));
  const sum = (how: string) => modifiers.filter((entry) => entry.how === how).reduce((total, { amount }) => total + amount, 0);
  const base = (numberOf(attribute.base) ?? 20) + sum("add_value");
  const whole = base * (1 + sum("add_multiplied_base"));
  return modifiers.filter((entry) => entry.how === "add_multiplied_total").reduce((total, { amount }) => total * (1 + amount), whole);
}

export function readPlace(player: CompoundTag): unknown {
  const [x, y, z] = numbers(player.Pos);
  const [yaw, pitch] = numbers(player.Rotation).map((angle) => Number(angle.toPrecision(7)));
  return { dimension: text(player.Dimension), x, y, z, yaw, pitch };
}

function readSlots(player: CompoundTag, list: "Inventory" | "EnderItems"): Record<string, unknown> {
  return Object.fromEntries(compounds(player[list]).map((stack) => [slotName({ list, slot: numberOf(stack.Slot)! }), readItem(stack)]));
}

export function readPlayer(id: string, player: CompoundTag, isOwner: boolean): unknown {
  const equipment = Object.entries(compound(player.equipment)).map(([slot, stack]) => [slotName({ equipment: slot }), readItem(compound(stack))]);
  return {
    player: id,
    isOwner,
    gameMode: ["survival", "creative", "adventure", "spectator"][numberOf(player.playerGameType) ?? -1],
    place: readPlace(player),
    health: numberOf(player.Health),
    mostHealth: mostHealth(player),
    food: numberOf(player.foodLevel),
    xp: { level: numberOf(player.XpLevel), progress: plain(player.XpP) },
    respawn: plain(player.respawn),
    selectedSlot: `hotbar.${numberOf(player.SelectedItemSlot) ?? 0}`,
    slots: { ...readSlots(player, "Inventory"), ...Object.fromEntries(equipment) },
    enderChest: readSlots(player, "EnderItems"),
  };
}

export async function playerFile(world: World, id: string | undefined): Promise<Tree> {
  const wanted = id ?? world.owner;
  if (wanted === undefined) {
    throw new Refusal(`${world.name} doesn't say whose it is, so name the player: ${world.players.join(", ")}`);
  }
  if (!world.players.includes(wanted)) {
    throw new Refusal(`${world.name} has no player ${wanted}; it has ${world.players.join(", ") || "none"}`);
  }
  return await world.required(`${world.playerFolder}/${wanted}.dat`);
}

export async function readPlayers(world: World): Promise<unknown[]> {
  const players: unknown[] = [];
  for (const id of world.players) {
    players.push(readPlayer(id, (await playerFile(world, id)).data, id === world.owner));
  }
  return players;
}
