import { isCompound, type CompoundTag, type Tag } from "./nbt.ts";
import type { Path } from "./world.ts";

/** What tells one entry of a list from another wherever it stands in the list, for the kinds of list the game keeps. */
export function entryKey(entry: CompoundTag): string | undefined {
  if (entry.x !== undefined && entry.y !== undefined && entry.z !== undefined) {
    return `${entry.x},${entry.y},${entry.z}`;
  }
  if (entry.Y !== undefined) {
    return `Y${entry.Y}`;
  }
  if (entry.Slot !== undefined) {
    return `Slot${entry.Slot}`;
  }
  if (typeof entry.Name === "string" && typeof entry.Objective === "string") {
    return `${entry.Objective} ${entry.Name}`;
  }
  return undefined;
}

function byKey(list: Tag[]): Map<string, Tag> | undefined {
  const entries = new Map<string, Tag>();
  for (const entry of list) {
    const key = isCompound(entry) ? entryKey(entry) : undefined;
    if (key === undefined || entries.has(key)) {
      return undefined;
    }
    entries.set(key, entry);
  }
  return entries;
}

function sameNumbers(a: Number, b: Number): boolean {
  return a.constructor === b.constructor && Object.is(Number(a), Number(b));
}

function* mapDifferences(a: Map<string, Tag>, b: Map<string, Tag>, path: Path): Generator<Path> {
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const [before, after] = [a.get(key), b.get(key)];
    if (before === undefined || after === undefined) {
      yield [...path, key];
    } else {
      yield* differences(before, after, [...path, key]);
    }
  }
}

/** Every place two trees differ. The order of names in a compound, and of entries told apart by a key, doesn't count. */
export function* differences(a: Tag, b: Tag, path: Path = []): Generator<Path> {
  if (isCompound(a) && isCompound(b)) {
    yield* mapDifferences(new Map(Object.entries(a) as [string, Tag][]), new Map(Object.entries(b) as [string, Tag][]), path);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    const [before, after] = [a as Tag[], b as Tag[]];
    const [first, second] = [byKey(before), byKey(after)];
    if (first !== undefined && second !== undefined) {
      yield* mapDifferences(first, second, path);
    } else if (before.length !== after.length) {
      yield path;
    } else {
      for (const [at, value] of before.entries()) {
        yield* differences(value, after[at]!, [...path, String(at)]);
      }
    }
  } else if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);
    if (a.constructor !== b.constructor || !bytes(a).equals(bytes(b))) {
      yield path;
    }
  } else if (a instanceof Number && b instanceof Number) {
    if (!sameNumbers(a, b)) {
      yield path;
    }
  } else if (!Object.is(a, b)) {
    yield path;
  }
}

export function isTouched(path: Path, touched: Path[]): boolean {
  return touched.some((outer) => outer.length <= path.length && outer.every((part, at) => part === path[at]));
}
