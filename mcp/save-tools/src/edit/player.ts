import { fullId, type GameData } from "../game-data.ts";
import { changedStack, readItem, type ItemEdit } from "../items.ts";
import { Refusal } from "../refusal.ts";
import { mostHealth, playerFile, readPlace, slotPlace, stackIn } from "../views/players.ts";
import { compound, compounds, Float32, Int32, Int8, numberOf, plain, type CompoundTag } from "../world/nbt.ts";
import type { World } from "../world/world.ts";
import type { Reading } from "./reading.ts";

/** How far from the middle the game lets anything be. */
const FARTHEST = 30_000_000;
const HIGHEST = 20_000_000;

const reading = (what: string, id: string | undefined, read: (player: CompoundTag) => unknown): Reading => ({
  what: `${id === undefined ? "the player" : `player ${id}`}'s ${what}`,
  read: async (world) => read((await playerFile(world, id)).data),
});

/** Slots are listed in order, as the game writes them. */
function putInList(list: CompoundTag[], slot: number, stack: CompoundTag | undefined): CompoundTag[] {
  const others = list.filter((entry) => numberOf(entry.Slot) !== slot);
  const all = stack === undefined ? others : [...others, { Slot: new Int8(slot), ...stack }];
  return all.sort((a, b) => (numberOf(a.Slot) ?? 0) - (numberOf(b.Slot) ?? 0));
}

export async function setPlayerSlot(world: World, data: GameData, id: string | undefined, slot: string, edit: ItemEdit): Promise<Reading[]> {
  const place = slotPlace(slot);
  const file = await playerFile(world, id);
  const player = file.data;
  const { Slot: _, ...there } = stackIn(player, place) ?? {};
  const stack = changedStack(Object.keys(there).length === 0 ? undefined : there, edit, data);
  // The game leaves out a list or compound that is empty; then the whole of it is new.
  const hadList = player["equipment" in place ? "equipment" : place.list] !== undefined;
  if ("equipment" in place) {
    const { [place.equipment]: __, ...others } = compound(player.equipment);
    player.equipment = stack === undefined ? others : { ...others, [place.equipment]: stack };
    file.touch(...hadList ? ["equipment", place.equipment] : ["equipment"]);
  } else {
    player[place.list] = putInList(compounds(player[place.list]), place.slot, stack);
    file.touch(...hadList ? [place.list, `Slot${place.slot}`] : [place.list]);
  }
  return [reading(slot, id, (from) => readItem(stackIn(from, place)))];
}

export async function setXp(world: World, id: string | undefined, level: number | undefined, progress: number | undefined): Promise<Reading[]> {
  if (level === undefined && progress === undefined) {
    throw new Refusal("say what is to change: level or progress");
  }
  const file = await playerFile(world, id);
  if (level !== undefined) {
    if (!Number.isInteger(level) || level < 0 || level > 2 ** 31 - 1) {
      throw new Refusal(`a level is a whole number from 0 to ${2 ** 31 - 1}, not ${level}`);
    }
    file.data.XpLevel = new Int32(level);
    file.touch("XpLevel");
  }
  if (progress !== undefined) {
    if (!(progress >= 0 && progress < 1)) {
      throw new Refusal(`progress to the next level is from 0 up to but not 1, not ${progress}`);
    }
    file.data.XpP = new Float32(Math.fround(progress));
    file.touch("XpP");
  }
  return [reading("xp", id, (player) => ({ level: numberOf(player.XpLevel), progress: plain(player.XpP) }))];
}

export async function setHealth(world: World, id: string | undefined, health: number): Promise<Reading[]> {
  const file = await playerFile(world, id);
  const player = file.data;
  if ((numberOf(player.Health) ?? 0) <= 0) {
    throw new Refusal("the player is dead; respawn in the game first");
  }
  const most = mostHealth(player);
  if (!(health > 0 && health <= most)) {
    throw new Refusal(`this player's health is over 0 and at most ${most}, not ${health}`);
  }
  player.Health = new Float32(Math.fround(health));
  file.touch("Health");
  return [reading("health", id, (from) => plain(from.Health))];
}

export interface PlaceEdit {
  x: number;
  y: number;
  z: number;
  dimension?: string | undefined;
  yaw?: number | undefined;
  pitch?: number | undefined;
}

export async function setPlace(world: World, id: string | undefined, { x, y, z, dimension, yaw, pitch }: PlaceEdit): Promise<Reading[]> {
  const file = await playerFile(world, id);
  const player = file.data;
  if (player.RootVehicle !== undefined) {
    throw new Refusal("the player rides something, which is saved with them; get off in the game first");
  }
  if (player.sleeping_pos !== undefined) {
    throw new Refusal("the player is in a bed; get up in the game first");
  }
  if (!(Math.abs(x) <= FARTHEST && Math.abs(z) <= FARTHEST && Math.abs(y) <= HIGHEST)) {
    throw new Refusal(`a place is within ${FARTHEST} blocks of the middle and ${HIGHEST} up or down`);
  }
  if (dimension !== undefined) {
    const wanted = fullId(dimension);
    const known = await world.dimensions();
    if (!known.includes(wanted)) {
      throw new Refusal(`${world.name} has no dimension ${wanted}; it has ${known.join(", ")}`);
    }
    player.Dimension = wanted;
    file.touch("Dimension");
  }
  const [oldYaw, oldPitch] = Array.isArray(player.Rotation) ? player.Rotation.map((angle) => Number(angle)) : [0, 0];
  if (pitch !== undefined && Math.abs(pitch) > 90) {
    throw new Refusal(`pitch is from -90, straight up, to 90, straight down, not ${pitch}`);
  }
  player.Pos = [x, y, z];
  player.Rotation = [new Float32(Math.fround(yaw ?? oldYaw!)), new Float32(Math.fround(pitch ?? oldPitch!))];
  player.Motion = [0, 0, 0];
  player.fall_distance = 0;
  ["Pos", "Rotation", "Motion", "fall_distance"].forEach((name) => file.touch(name));
  return [reading("place", id, readPlace)];
}
