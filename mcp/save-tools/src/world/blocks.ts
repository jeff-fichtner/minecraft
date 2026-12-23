import type { BlockState, GameData } from "../game-data.ts";
import { compound, compounds, isCompound, numberOf, text, type CompoundTag, type Tag } from "./nbt.ts";
import type { Tree } from "./world.ts";

const BLOCKS = 4096;
const LEAST_BITS = 4;

export interface Position {
  x: number;
  y: number;
  z: number;
}

/** The blocks of a section: 16 by 16 by 16, as places in a list of states. */
export interface Blocks {
  palette: BlockState[];
  /** By `blockIndex`. */
  places: Uint16Array;
}

export function blockIndex(x: number, y: number, z: number): number {
  return ((y & 15) << 8) | ((z & 15) << 4) | (x & 15);
}

/** The text commands use for a block with its state. */
export function blockText({ name, properties }: BlockState): string {
  const pairs = Object.entries(properties).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => `${key}=${value}`);
  return pairs.length === 0 ? name : `${name}[${pairs.join(",")}]`;
}

function bitsFor(states: number): number {
  return Math.max(LEAST_BITS, Math.ceil(Math.log2(states)));
}

/** In a list of unlike values the game puts each one that isn't a compound into one of its own, under no name. */
const UNNAMED = "";

/**
 * A state is stored as the block's name alone when every property has its default, and otherwise as `id` with all
 * `properties`. Before Minecraft 26.3 it was always `Name` with `Properties`.
 */
function readState(entry: Tag, data: GameData): BlockState {
  const stored = isCompound(entry) ? entry : { [UNNAMED]: entry };
  const name = text(stored[UNNAMED] ?? stored.id ?? stored.Name)!;
  const properties = Object.entries(compound(stored.properties ?? stored.Properties)).map(([key, value]) => [key, String(value)]);
  return { name, properties: { ...data.defaultsOf(name), ...Object.fromEntries(properties) } };
}

function writePalette(palette: BlockState[], data: GameData): Tag[] {
  const isDefault = ({ name, properties }: BlockState) => Object.entries(properties).every(([key, value]) => data.defaultsOf(name)[key] === value);
  if (palette.every(isDefault)) {
    return palette.map(({ name }) => name);
  }
  return palette.map((state) => (isDefault(state) ? { [UNNAMED]: state.name } : { id: state.name, properties: { ...state.properties } }));
}

export function readBlocks(section: CompoundTag, data: GameData): Blocks {
  const states = compound(section.block_states);
  const palette = (Array.isArray(states.palette) ? states.palette as Tag[] : []).map((entry) => readState(entry, data));
  const places = new Uint16Array(BLOCKS);
  if (states.data instanceof BigInt64Array) {
    const bits = bitsFor(palette.length);
    const each = Math.floor(64 / bits);
    const mask = (1n << BigInt(bits)) - 1n;
    for (let at = 0; at < BLOCKS; at += 1) {
      places[at] = Number((states.data[Math.floor(at / each)]! >> BigInt((at % each) * bits)) & mask);
    }
  }
  return { palette, places };
}

function writeBlocks(section: CompoundTag, { palette, places }: Blocks, data: GameData): void {
  const states: CompoundTag = { palette: writePalette(palette, data) };
  if (palette.length > 1) {
    const bits = bitsFor(palette.length);
    const each = Math.floor(64 / bits);
    const packed = new BigUint64Array(Math.ceil(BLOCKS / each));
    for (let at = 0; at < BLOCKS; at += 1) {
      packed[Math.floor(at / each)]! |= BigInt(places[at]!) << BigInt((at % each) * bits);
    }
    states.data = new BigInt64Array(packed.buffer);
  }
  section.block_states = states;
}

/** The part of a chunk that holds the blocks at a height. Parts that only hold light are left out. */
export function sectionAt(chunk: CompoundTag, y: number): CompoundTag | undefined {
  return compounds(chunk.sections).find((section) => numberOf(section.Y) === y >> 4 && section.block_states !== undefined);
}

export function blockAt(chunk: CompoundTag, { x, y, z }: Position, data: GameData): BlockState | undefined {
  const section = sectionAt(chunk, y);
  if (section === undefined) {
    return undefined;
  }
  const { palette, places } = readBlocks(section, data);
  return palette[places[blockIndex(x, y, z)]!];
}

/** Sets blocks of one section, and reads them back to see that these and no others changed. */
export function setBlocks(chunk: Tree, section: CompoundTag, indexes: number[], state: BlockState, data: GameData): void {
  const before = readBlocks(section, data);
  const wanted = blockText(state);
  const palette = [...before.palette];
  let place = palette.findIndex((entry) => blockText(entry) === wanted);
  if (place < 0) {
    place = palette.push(state) - 1;
  }
  const places = before.places.slice();
  for (const index of indexes) {
    places[index] = place;
  }
  writeBlocks(section, { palette, places }, data);
  chunk.touch("sections", `Y${section.Y}`, "block_states");
  const after = readBlocks(section, data);
  const changed = new Set(indexes);
  for (let at = 0; at < BLOCKS; at += 1) {
    const expected = changed.has(at) ? wanted : blockText(before.palette[before.places[at]!]!);
    if (blockText(after.palette[after.places[at]!]!) !== expected) {
      throw new Error(`block ${at} of a section doesn't come back as it was set`);
    }
  }
}

export function blockEntityAt(chunk: CompoundTag, { x, y, z }: Position): CompoundTag | undefined {
  return compounds(chunk.block_entities).find((entity) => numberOf(entity.x) === x && numberOf(entity.y) === y && numberOf(entity.z) === z);
}
