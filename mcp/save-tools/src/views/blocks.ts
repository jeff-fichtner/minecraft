import { Refusal } from "../refusal.ts";
import { chunksOf, countChunks, indexesIn, isInArea, positionOf, refuseLargeArea, type Area } from "../world/area.ts";
import { blockAt, blockText, readBlocks, type Position } from "../world/blocks.ts";
import { compound, compounds, isCompound, numberOf, numbers, plain, readTree, text, uuidText, type CompoundTag } from "../world/nbt.ts";
import type { World } from "../world/world.ts";
import { readItem } from "../items.ts";

export const FULL = "minecraft:full";

const place = (entity: CompoundTag): Position => ({ x: numberOf(entity.x)!, y: numberOf(entity.y)!, z: numberOf(entity.z)! });

/** Every chunk of an area that the world has finished making. */
async function* fullChunks(world: World, dimension: string, area: Area): AsyncGenerator<{ x: number; z: number; chunk: CompoundTag }> {
  for (const { x, z } of chunksOf(area)) {
    const chunk = await world.lookAtChunk(dimension, "region", x, z);
    if (chunk !== undefined && text(chunk.Status) === FULL) {
      yield { x, z, chunk };
    }
  }
}

/** How often each block state stands in an area. */
export async function countBlocks(world: World, dimension: string, area: Area): Promise<Record<string, number>> {
  const counts = new Map<string, number>();
  for await (const { x, z, chunk } of fullChunks(world, dimension, area)) {
    for (const section of compounds(chunk.sections).filter((part) => part.block_states !== undefined)) {
      const indexes = indexesIn(area, x, numberOf(section.Y)!, z);
      if (indexes.length === 0) {
        continue;
      }
      const { palette, places } = readBlocks(section, world.data);
      const names = palette.map(blockText);
      for (const index of indexes) {
        const name = names[places[index]!]!;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
  }
  return Object.fromEntries([...counts].sort(([, a], [, b]) => b - a));
}

/** Where blocks stand in an area whose text contains `wanted`, up to `most` of them. */
async function findBlocks(world: World, dimension: string, area: Area, wanted: string, most: number): Promise<unknown[]> {
  const found: unknown[] = [];
  for await (const { x, z, chunk } of fullChunks(world, dimension, area)) {
    for (const section of compounds(chunk.sections).filter((part) => part.block_states !== undefined)) {
      const { palette, places } = readBlocks(section, world.data);
      const names = palette.map(blockText);
      if (!names.some((name) => name.includes(wanted))) {
        continue;
      }
      for (const index of indexesIn(area, x, numberOf(section.Y)!, z)) {
        const name = names[places[index]!]!;
        if (name.includes(wanted)) {
          found.push({ ...positionOf(index, x, numberOf(section.Y)!, z), block: name });
          if (found.length === most) {
            return found;
          }
        }
      }
    }
  }
  return found;
}

export async function readArea(world: World, dimension: string, area: Area, block: string | undefined, most: number): Promise<unknown> {
  const blockEntities: unknown[] = [];
  refuseLargeArea(area);
  let missing = countChunks(area);
  for await (const { chunk } of fullChunks(world, dimension, area)) {
    missing -= 1;
    blockEntities.push(...compounds(chunk.block_entities).filter((entity) => isInArea(area, place(entity))).map(plain));
  }
  return {
    dimension,
    blocks: await countBlocks(world, dimension, area),
    ...(block === undefined ? {} : { found: await findBlocks(world, dimension, area, block, most) }),
    blockEntities: blockEntities.slice(0, most),
    ...(blockEntities.length > most ? { blockEntitiesLeftOut: blockEntities.length - most } : {}),
    chunksNotMadeYet: missing,
  };
}

export interface Holder {
  kind: string;
  dimension: string;
  x: number;
  y: number;
  z: number;
  entity?: string;
  /** Set for a loot chest nobody has opened: what it holds is decided when it is. */
  unopened?: string;
  slots: Record<string, unknown>;
}

const HOLDS = ["Items", "LootTable", "RecordItem", "Book", "item"];

function readHolder(entity: CompoundTag, dimension: string, { x, y, z }: Position): Holder | undefined {
  const slots: Record<string, unknown> = Object.fromEntries(compounds(entity.Items).map((stack) => [String(numberOf(stack.Slot) ?? 0), readItem(stack)]));
  for (const single of ["RecordItem", "Book", "item"]) {
    if (isCompound(entity[single]) && compound(entity[single]).id !== undefined) {
      slots[single] = readItem(compound(entity[single]));
    }
  }
  const loot = text(entity.LootTable);
  if (Object.keys(slots).length === 0 && loot === undefined && entity.Items === undefined) {
    return undefined;
  }
  const id = uuidText(entity.UUID);
  return { kind: text(entity.id)!, dimension, x, y, z, ...(id === undefined ? {} : { entity: id }), ...(loot === undefined ? {} : { unopened: loot }), slots };
}

/** What holds items in a dimension: block entities, and entities that carry some, such as a chest minecart. */
export async function readHolders(world: World, dimension: string, area: Area | undefined): Promise<Holder[]> {
  const holders: Holder[] = [];
  const add = (entity: CompoundTag, at: Position) => {
    const holder = area === undefined || isInArea(area, at) ? readHolder(entity, dimension, at) : undefined;
    if (holder !== undefined) {
      holders.push(holder);
    }
  };
  for (const kind of ["region", "entities"] as const) {
    for (const { x, z } of await world.regionPlaces(dimension, kind)) {
      if (area !== undefined && (x < area.from.x >> 9 || x > area.to.x >> 9 || z < area.from.z >> 9 || z > area.to.z >> 9)) {
        continue;
      }
      const { region } = (await world.readRegion(dimension, kind, x, z))!;
      for (const index of region.indexes) {
        const bytes = region.bytes(index)!;
        if (!HOLDS.some((name) => bytes.includes(name))) {
          continue;
        }
        const chunk = (await readTree(bytes)).data;
        compounds(chunk.block_entities).forEach((entity) => add(entity, place(entity)));
        compounds(chunk.Entities).forEach((entity) => {
          const [entityX, entityY, entityZ] = numbers(entity.Pos).map(Math.floor);
          add(entity, { x: entityX!, y: entityY!, z: entityZ! });
        });
      }
    }
  }
  return holders;
}

/** The block at a place the world has made. */
export async function requiredBlock(world: World, dimension: string, at: Position): Promise<{ block: string; name: string }> {
  const chunk = await world.lookAtChunk(dimension, "region", at.x >> 4, at.z >> 4);
  if (chunk === undefined || text(chunk.Status) !== FULL) {
    throw new Refusal(`the world hasn't made the chunk at ${at.x}, ${at.z} in ${dimension} yet`);
  }
  const state = blockAt(chunk, at, world.data);
  if (state === undefined) {
    throw new Refusal(`${at.y} is above or below the blocks of ${dimension}`);
  }
  return { block: blockText(state), name: state.name };
}
