import { deflateSync, gunzipSync, inflateSync } from "node:zlib";
import { Refusal } from "../refusal.ts";

const SECTOR = 4096;
const CHUNKS = 1024;
const GZIP = 1;
const ZLIB = 2;
const PLAIN = 3;
/** Set in the packing byte when the chunk was too large for the region and lies in a file of its own. */
const OUTSIDE = 0x80;
const MOST_SECTORS = 255;

interface Stored {
  packing: number;
  data: Buffer;
  /** When the game last wrote the chunk, in seconds. */
  time: number;
}

/** Which place in a region file a chunk has. */
export function chunkIndex(chunkX: number, chunkZ: number): number {
  return (chunkX & 31) + (chunkZ & 31) * 32;
}

/**
 * A region file: up to 32 by 32 chunks, each packed by itself. A chunk that isn't set again keeps its packed bytes and its time.
 */
export class Region {
  readonly #chunks = new Map<number, Stored>();
  readonly #name: string;

  /** `outside` reads the file of a chunk kept outside the region, by its place. */
  constructor(file: Buffer, name: string, outside: (index: number) => Buffer) {
    this.#name = name;
    if (file.length === 0) {
      return;
    }
    if (file.length < 2 * SECTOR) {
      throw new Refusal(`${name} ends in the middle of its table of chunks`);
    }
    for (let index = 0; index < CHUNKS; index += 1) {
      const location = file.readUInt32BE(index * 4);
      if (location === 0) {
        continue;
      }
      const start = (location >>> 8) * SECTOR;
      const length = start + 5 <= file.length ? file.readUInt32BE(start) : 0;
      if (length < 1 || start + 4 + length > file.length) {
        throw new Refusal(`${name} is damaged: chunk ${index} lies outside the file`);
      }
      const packing = file[start + 4]!;
      const data = (packing & OUTSIDE) === 0 ? file.subarray(start + 5, start + 4 + length) : outside(index);
      this.#chunks.set(index, { packing, data, time: file.readUInt32BE(SECTOR + index * 4) });
    }
  }

  get indexes(): number[] {
    return [...this.#chunks.keys()];
  }

  /** The chunk as it lies in the file, still packed. */
  stored(index: number): Stored | undefined {
    return this.#chunks.get(index);
  }

  bytes(index: number): Buffer | undefined {
    const chunk = this.#chunks.get(index);
    if (chunk === undefined) {
      return undefined;
    }
    switch (chunk.packing & ~OUTSIDE) {
      case GZIP:
        return gunzipSync(chunk.data);
      case ZLIB:
        return inflateSync(chunk.data);
      case PLAIN:
        return chunk.data;
      default:
        throw new Refusal(`${this.#name} is packed in a way these tools don't read (kind ${chunk.packing & ~OUTSIDE})`);
    }
  }

  set(index: number, bytes: Buffer): void {
    const chunk = this.#chunks.get(index);
    if (chunk === undefined) {
      throw new Error(`${this.#name} has no chunk ${index}`);
    }
    const data = deflateSync(bytes);
    if ((chunk.packing & OUTSIDE) !== 0 || Math.ceil((data.length + 5) / SECTOR) > MOST_SECTORS) {
      throw new Refusal(`a chunk in ${this.#name} is over 1 MB, which the game keeps in a file of its own; such a chunk is only read`);
    }
    this.#chunks.set(index, { packing: ZLIB, data, time: chunk.time });
  }

  toFile(): Buffer {
    const table = Buffer.alloc(2 * SECTOR);
    const parts: Buffer[] = [table];
    let sector = 2;
    for (const [index, { packing, data, time }] of this.#chunks) {
      const held = (packing & OUTSIDE) === 0 ? data : Buffer.alloc(0);
      const sectors = Math.ceil((held.length + 5) / SECTOR);
      const part = Buffer.alloc(sectors * SECTOR);
      part.writeUInt32BE(held.length + 1, 0);
      part[4] = packing;
      held.copy(part, 5);
      parts.push(part);
      table.writeUInt32BE(sector * 256 + sectors, index * 4);
      table.writeUInt32BE(time, SECTOR + index * 4);
      sector += sectors;
    }
    return Buffer.concat(parts);
  }
}
