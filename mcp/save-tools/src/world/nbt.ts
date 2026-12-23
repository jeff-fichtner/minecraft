import { gunzipSync, gzipSync } from "node:zlib";
import { Float32, Int16, Int32, Int8, NBTData, read, write, type CompoundTag, type ListTag, type Tag } from "nbtify";

export { Float32, Int16, Int32, Int8, parse, stringify, type CompoundTag, type ListTag, type Tag } from "nbtify";

const GZIP = 0x1f;

/** Unpacked bytes to values. Every number keeps its kind: Int8, Int16, Int32, bigint, Float32, or number for a double. */
export async function readTree(bytes: Uint8Array): Promise<NBTData<CompoundTag>> {
  return await read<CompoundTag>(bytes, { rootName: true, endian: "big", compression: null, bedrockLevel: false, strict: true });
}

export async function writeTree(tree: NBTData<CompoundTag>): Promise<Buffer> {
  return Buffer.from(await write(tree));
}

/** A .dat file is packed with gzip, or not at all. */
export function unpackFile(file: Buffer): Buffer {
  return file[0] === GZIP ? gunzipSync(file) : file;
}

/** Packs as the file it stands in for was packed. */
export function packFile(bytes: Buffer, original: Buffer): Buffer {
  return original[0] === GZIP ? gzipSync(bytes) : bytes;
}

export function isCompound(tag: Tag | undefined): tag is CompoundTag {
  return typeof tag === "object" && tag !== null && Object.getPrototypeOf(tag) === Object.prototype;
}

export function compound(tag: Tag | undefined): CompoundTag {
  return isCompound(tag) ? tag : {};
}

export function compounds(tag: Tag | undefined): CompoundTag[] {
  return Array.isArray(tag) ? tag.filter((item): item is CompoundTag => isCompound(item as Tag)) : [];
}

export function text(tag: Tag | undefined): string | undefined {
  return typeof tag === "string" ? tag : undefined;
}

export function numberOf(tag: Tag | undefined): number | undefined {
  if (typeof tag === "bigint") {
    return Number(tag);
  }
  return typeof tag === "number" || tag instanceof Number ? Number(tag) : undefined;
}

export function numbers(tag: Tag | undefined): number[] {
  if (tag instanceof Int32Array || tag instanceof Int8Array) {
    return [...tag];
  }
  return Array.isArray(tag) ? tag.map((item) => numberOf(item as Tag) ?? Number.NaN) : [];
}

export function flag(tag: Tag | undefined): boolean {
  return tag === true || numberOf(tag) === 1;
}

/** Values in plain JSON. A whole number too large for JSON becomes text. */
export function plain(tag: Tag | undefined): unknown {
  if (typeof tag === "bigint") {
    return Number.isSafeInteger(Number(tag)) ? Number(tag) : tag.toString();
  }
  if (tag instanceof Float32) {
    return Number(Number(tag).toPrecision(7));
  }
  if (tag instanceof Number) {
    return Number(tag);
  }
  if (Array.isArray(tag)) {
    return tag.map((item) => plain(item as Tag));
  }
  if (ArrayBuffer.isView(tag)) {
    return [...(tag as Int32Array | BigInt64Array)].map((item) => plain(item as Tag));
  }
  if (isCompound(tag)) {
    return Object.fromEntries(Object.entries(tag).map(([key, value]) => [key, plain(value)]));
  }
  return tag;
}

/** Four whole numbers, as the game keeps an id, in the form it is written in names and commands. */
export function uuidText(tag: Tag | undefined): string | undefined {
  if (!(tag instanceof Int32Array) || tag.length !== 4) {
    return undefined;
  }
  const hex = [...tag].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
