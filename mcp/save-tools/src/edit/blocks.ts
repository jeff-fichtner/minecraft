import type { GameData } from "../game-data.ts";
import { changedStack, readItem, type ItemEdit } from "../items.ts";
import { Refusal } from "../refusal.ts";
import { countBlocks, FULL, requiredBlock } from "../views/blocks.ts";
import { chunksOf, indexesIn, isInArea, positionOf, refuseLargeArea, type Area } from "../world/area.ts";
import { blockAt, blockEntityAt, readBlocks, sectionAt, setBlocks, type Position } from "../world/blocks.ts";
import { compound, compounds, Int32, Int8, numberOf, numbers, text, type CompoundTag } from "../world/nbt.ts";
import type { Tree, World } from "../world/world.ts";
import type { Reading } from "./reading.ts";

const key = ({ x, y, z }: Position) => `${x},${y},${z}`;

function positionOfEntity(entity: CompoundTag): Position {
  return { x: numberOf(entity.x)!, y: numberOf(entity.y)!, z: numberOf(entity.z)! };
}

function newBlockEntity(kind: string, { x, y, z }: Position): CompoundTag {
  return { id: kind, x: new Int32(x), y: new Int32(y), z: new Int32(z), keepPacked: new Int8(0) };
}

/** Sets what one slot of a block holds, such as a chest, a furnace or a hopper. */
export async function setContainerSlot(world: World, data: GameData, dimension: string, at: Position, slot: number, edit: ItemEdit): Promise<Reading[]> {
  const { block, name } = await requiredBlock(world, dimension, at);
  const kind = data.block(name);
  if (kind.container === undefined) {
    throw new Refusal(`${block} at ${key(at)} has no slots these tools fill`);
  }
  const { slots } = kind.container;
  if (!Number.isInteger(slot) || slot < 0 || slot >= slots) {
    throw new Refusal(`${name} has the slots 0 to ${slots - 1}, not ${slot}`);
  }
  const chunk = (await world.chunk(dimension, "region", at.x >> 4, at.z >> 4))!;
  let holder = blockEntityAt(chunk.data, at);
  if (holder?.LootTable !== undefined) {
    throw new Refusal(`${name} at ${key(at)} hasn't been opened yet: the game decides what is in it when it is`);
  }
  if (holder === undefined) {
    holder = newBlockEntity(kind.blockEntity!, at);
    chunk.data.block_entities = [...compounds(chunk.data.block_entities), holder];
    chunk.touch("block_entities", key(at));
  }
  chunk.touch("block_entities", key(at), "Items", ...(holder.Items === undefined ? [] : [`Slot${slot}`]));
  const items = compounds(holder.Items);
  const { Slot: _, ...there } = items.find((stack) => numberOf(stack.Slot) === slot) ?? {};
  const stack = changedStack(Object.keys(there).length === 0 ? undefined : there, edit, data);
  const others = items.filter((entry) => numberOf(entry.Slot) !== slot);
  holder.Items = [...others, ...(stack === undefined ? [] : [{ Slot: new Int8(slot), ...stack }])]
    .sort((a, b) => numberOf(a.Slot)! - numberOf(b.Slot)!);
  return [{ what: `${name} at ${key(at)} in ${dimension}, slot ${slot}`, read: async (from) => {
    const found = blockEntityAt((await from.lookAtChunk(dimension, "region", at.x >> 4, at.z >> 4))!, at);
    return readItem(compounds(found?.Items).find((entry) => numberOf(entry.Slot) === slot));
  } }];
}

/**
 * Tells the game to look again for workstations, beds and the like in a part of a chunk. It keeps the kind and the claims of
 * every place it has on record, so the places where another block now stands are taken off it.
 */
async function recheckPointsOfInterest(world: World, dimension: string, x: number, sectionY: number, z: number, replaced: Set<string>): Promise<void> {
  const file = await world.chunk(dimension, "poi", x, z);
  const section = compound(file?.data.Sections)[String(sectionY)];
  if (file !== undefined && section !== undefined) {
    compound(section).Valid = new Int8(0);
    file.touch("Sections", String(sectionY), "Valid");
    const records = compounds(compound(section).Records);
    const kept = records.filter((record) => !replaced.has(numbers(record.pos).join()));
    if (kept.length < records.length) {
      compound(section).Records = kept;
      file.touch("Sections", String(sectionY), "Records");
    }
  }
}

/**
 * What a block keeps beside its state, such as a chest's contents, goes when another block takes its place and stays when only
 * the state changes, as in the game. A new block that needs such a record gets an empty one.
 */
function changeBlockEntities(chunk: Tree, data: GameData, name: string, area: Area, positions: Position[]): void {
  const { blockEntity } = data.block(name);
  const inArea = (entity: CompoundTag) => isInArea(area, positionOfEntity(entity));
  const staying = (entity: CompoundTag) => entity.id === blockEntity && blockAt(chunk.data, positionOfEntity(entity), data)?.name === name;
  const all = compounds(chunk.data.block_entities);
  const kept = all.filter((entity) => !inArea(entity) || staying(entity));
  const keptAt = new Set(kept.map((entity) => key(positionOfEntity(entity))));
  const added = blockEntity === undefined ? [] : positions.filter((at) => !keptAt.has(key(at))).map((at) => newBlockEntity(blockEntity, at));
  if (kept.length < all.length || added.length > 0) {
    chunk.data.block_entities = [...kept, ...added];
    [...all.filter((entity) => !kept.includes(entity)), ...added].forEach((entity) => chunk.touch("block_entities", key(positionOfEntity(entity))));
  }
}

/** Fills an area with one block. */
export async function fillBlocks(world: World, data: GameData, dimension: string, area: Area, block: string): Promise<Reading[]> {
  const state = data.parseBlock(block);
  refuseLargeArea(area);
  for (const { x, z } of chunksOf(area)) {
    const chunk = await world.chunk(dimension, "region", x, z);
    if (chunk === undefined || text(chunk.data.Status) !== FULL) {
      throw new Refusal(`the world hasn't made the chunk at ${x * 16}, ${z * 16} in ${dimension} yet, and would make it over the blocks`);
    }
    const sectionYs = Array.from({ length: (area.to.y >> 4) - (area.from.y >> 4) + 1 }, (_, at) => (area.from.y >> 4) + at);
    const sections = sectionYs.map((sectionY) => ({ sectionY, section: sectionAt(chunk.data, sectionY * 16), indexes: indexesIn(area, x, sectionY, z) }));
    if (sections.some(({ section }) => section === undefined)) {
      throw new Refusal(`the area goes above or below the blocks of ${dimension}`);
    }
    const positions = sections.flatMap(({ sectionY, indexes }) => indexes.map((index) => positionOf(index, x, sectionY, z)));
    changeBlockEntities(chunk, data, state.name, area, positions);
    for (const { sectionY, section, indexes } of sections) {
      const { palette, places } = readBlocks(section!, data);
      const replaced = indexes.filter((index) => palette[places[index]!]!.name !== state.name).map((index) => key(positionOf(index, x, sectionY, z)));
      setBlocks(chunk, section!, indexes, state, data);
      await recheckPointsOfInterest(world, dimension, x, sectionY, z, new Set(replaced));
    }
    delete chunk.data.Heightmaps;
    chunk.touch("Heightmaps");
  }
  world.relight.add(dimension);
  return [{ what: `blocks from ${key(area.from)} to ${key(area.to)} in ${dimension}`, read: (from) => countBlocks(from, dimension, area) }];
}
