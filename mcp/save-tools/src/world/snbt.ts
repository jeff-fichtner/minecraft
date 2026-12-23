import { getTagType } from "nbtify";
import { Refusal } from "../refusal.ts";
import { Float32, Int16, Int32, Int8, isCompound, type CompoundTag, type Tag } from "./nbt.ts";

/*
 * Values as commands write them, read by the game's rules. What the game would take and this doesn't is refused, never read as
 * something else: numbers in hexadecimal, in binary or with underscores, and lists of unlike values.
 */

const WORD = /[A-Za-z0-9._+-]+/y;
const STARTS_NUMBER = /^[0-9.+-]/;
const WHOLE = /^([+-]?(?:0|[1-9]\d*))([bsil]?)$/i;
const DECIMAL = /^([+-]?(?:\d+\.\d*|\.\d+|\d+(?=[efd]))(?:e[+-]?\d+)?)([fd]?)$/i;
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9._+-]*$/;
const BITS = { b: 8, s: 16, i: 32, l: 64 };
const ESCAPES: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", s: " ", t: "\t", "\\": "\\", "'": "'", "\"": "\"" };
const DEEPEST = 512;

type WholeKind = keyof typeof BITS;

function whole(digits: string, kind: WholeKind): bigint {
  const value = BigInt(digits);
  if (BigInt.asIntN(BITS[kind], value) !== value) {
    throw new Refusal(`${digits} is too large for its kind of number`);
  }
  return value;
}

function readNumber(word: string): Tag {
  const parts = WHOLE.exec(word);
  if (parts !== null) {
    const kind = (parts[2]!.toLowerCase() || "i") as WholeKind;
    const value = whole(parts[1]!, kind);
    switch (kind) {
      case "b":
        return new Int8(Number(value));
      case "s":
        return new Int16(Number(value));
      case "i":
        return new Int32(Number(value));
      case "l":
        return value;
    }
  }
  const decimal = DECIMAL.exec(word);
  if (decimal === null) {
    throw new Refusal(`${word} isn't a number written in plain decimal; put text that begins like one in quotes`);
  }
  const isFloat = decimal[2]!.toLowerCase() === "f";
  const value = isFloat ? Math.fround(Number(decimal[1])) : Number(decimal[1]);
  if (!Number.isFinite(value)) {
    throw new Refusal(`${word} is too large for its kind of number`);
  }
  return isFloat ? new Float32(value) : value;
}

class Reader {
  readonly #text: string;
  #at = 0;

  constructor(text: string) {
    this.#text = text;
  }

  readAll(): Tag {
    const value = this.#value(0);
    this.#skipSpace();
    if (this.#at < this.#text.length) {
      throw this.#unexpected();
    }
    return value;
  }

  #unexpected(): Refusal {
    const rest = this.#text.slice(this.#at, this.#at + 20);
    return new Refusal(`${this.#text} isn't a value as commands write it: ${rest === "" ? "it ends too early" : `it goes wrong at ${rest}`}`);
  }

  #skipSpace(): void {
    while (/\s/.test(this.#text[this.#at] ?? "")) {
      this.#at += 1;
    }
  }

  /** Goes past a sign, with any space before it, when it is the next. */
  #take(sign: string): boolean {
    this.#skipSpace();
    const isNext = this.#text[this.#at] === sign;
    if (isNext) {
      this.#at += 1;
    }
    return isNext;
  }

  #word(): string {
    WORD.lastIndex = this.#at;
    const word = WORD.exec(this.#text)?.[0];
    if (word === undefined) {
      throw this.#unexpected();
    }
    this.#at += word.length;
    return word;
  }

  #quoted(): string | undefined {
    this.#skipSpace();
    const quote = this.#text[this.#at];
    if (quote !== "\"" && quote !== "'") {
      return undefined;
    }
    this.#at += 1;
    let value = "";
    for (;;) {
      const sign = this.#text[this.#at];
      if (sign === undefined) {
        throw this.#unexpected();
      }
      if (sign === quote) {
        this.#at += 1;
        return value;
      }
      value += sign === "\\" ? this.#escape() : sign;
      this.#at += sign === "\\" ? 0 : 1;
    }
  }

  #escape(): string {
    const parts = /^\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|U([0-9a-f]{8})|([bfnrst\\'"]))/i.exec(this.#text.slice(this.#at, this.#at + 10));
    const code = Number.parseInt(parts?.[1] ?? parts?.[2] ?? parts?.[3] ?? "0", 16);
    const letter = parts?.[4];
    if (parts === null || code > 0x10ffff || (letter !== undefined && ESCAPES[letter] === undefined)) {
      throw this.#unexpected();
    }
    this.#at += parts[0].length;
    return letter === undefined ? String.fromCodePoint(code) : ESCAPES[letter]!;
  }

  #value(depth: number): Tag {
    if (depth > DEEPEST) {
      throw new Refusal(`values lie at most ${DEEPEST} deep in one another`);
    }
    if (this.#take("{")) {
      return this.#compound(depth);
    }
    if (this.#take("[")) {
      return this.#list(depth);
    }
    const quoted = this.#quoted();
    if (quoted !== undefined) {
      return quoted;
    }
    const word = this.#word();
    if (STARTS_NUMBER.test(word)) {
      return readNumber(word);
    }
    return /^(true|false)$/i.test(word) ? new Int8(word.toLowerCase() === "true" ? 1 : 0) : word;
  }

  /** Reads what is between commas up to the closing sign. The last may have a comma after it. */
  #each(end: string, read: () => void): void {
    while (!this.#take(end)) {
      read();
      if (!this.#take(",")) {
        if (!this.#take(end)) {
          throw this.#unexpected();
        }
        return;
      }
    }
  }

  #compound(depth: number): CompoundTag {
    const entries: [string, Tag][] = [];
    this.#each("}", () => {
      const name = this.#quoted() ?? this.#word();
      if (!this.#take(":")) {
        throw this.#unexpected();
      }
      entries.push([name, this.#value(depth + 1)]);
    });
    return Object.fromEntries(entries);
  }

  #list(depth: number): Tag {
    const array = /^\s*([BIL])\s*;/.exec(this.#text.slice(this.#at));
    if (array !== null) {
      this.#at += array[0].length;
      return this.#array(array[1]!.toLowerCase() as "b" | "i" | "l");
    }
    const list: Tag[] = [];
    this.#each("]", () => list.push(this.#value(depth + 1)));
    if (new Set(list.map((value) => getTagType(value))).size > 1) {
      throw new Refusal("a list of unlike values can't be written by these tools");
    }
    return list;
  }

  #array(kind: "b" | "i" | "l"): Tag {
    const values: bigint[] = [];
    this.#each("]", () => {
      this.#skipSpace();
      const word = this.#word();
      const parts = WHOLE.exec(word);
      const own = parts?.[2]!.toLowerCase();
      if (parts === null || (own !== "" && own !== kind)) {
        throw new Refusal(`${word} isn't a whole number of the kind this array holds`);
      }
      values.push(whole(parts[1]!, kind));
    });
    switch (kind) {
      case "b":
        return Int8Array.from(values, Number);
      case "i":
        return Int32Array.from(values, Number);
      case "l":
        return BigInt64Array.from(values);
    }
  }
}

export function parseValue(text: string): Tag {
  return new Reader(text).readAll();
}

function quote(text: string): string {
  const escaped = text.replace(/[\\"]/g, "\\$&").replace(/[\x00-\x1f]/g, (sign) => `\\x${sign.charCodeAt(0).toString(16).padStart(2, "0")}`);
  return `"${escaped}"`;
}

/** A value as commands write it, with the kind of every number. */
export function valueText(tag: Tag): string {
  if (typeof tag === "string") {
    return quote(tag);
  }
  if (typeof tag === "bigint") {
    return `${tag}L`;
  }
  if (typeof tag === "number") {
    return `${tag}d`;
  }
  if (tag instanceof Number) {
    const suffix = tag instanceof Int8 ? "b" : tag instanceof Int16 ? "s" : tag instanceof Float32 ? "f" : "";
    return `${tag}${suffix}`;
  }
  if (tag instanceof Int8Array) {
    return `[B;${[...tag].map((value) => `${value}B`).join(",")}]`;
  }
  if (tag instanceof Int32Array) {
    return `[I;${tag.join(",")}]`;
  }
  if (tag instanceof BigInt64Array) {
    return `[L;${[...tag].map((value) => `${value}L`).join(",")}]`;
  }
  if (Array.isArray(tag)) {
    return `[${tag.map((value) => valueText(value as Tag)).join(",")}]`;
  }
  if (!isCompound(tag)) {
    throw new Error("a value of an unknown kind");
  }
  return `{${Object.entries(tag).map(([name, value]) => `${PLAIN_NAME.test(name) ? name : quote(name)}:${valueText(value!)}`).join(",")}}`;
}
