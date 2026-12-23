import { getTagType } from "nbtify";
import { fullId, type GameData } from "../game-data.ts";
import { Refusal } from "../refusal.ts";
import { findScore, scoreboardFile, storagePath } from "../views/progress.ts";
import { compound, compounds, Int32, Int8, isCompound, numberOf, text, type CompoundTag, type Tag } from "../world/nbt.ts";
import { parseValue, valueText } from "../world/snbt.ts";
import type { World } from "../world/world.ts";
import type { Reading } from "./reading.ts";

const MOST = 2 ** 31 - 1;

/** Sets a holder's score, or takes it away with null. */
export async function setScore(world: World, data: GameData, objective: string, holder: string, value: number | null): Promise<Reading[]> {
  const file = await scoreboardFile(world);
  const scoreboard = compound(file.data.data);
  const known = compounds(scoreboard.Objectives);
  const found = known.find((entry) => entry.Name === objective);
  if (found === undefined) {
    throw new Refusal(`${world.name} has no objective ${objective}; scoreboards lists them`);
  }
  const criteria = text(found.CriteriaName) ?? "dummy";
  if (data.readOnlyCriteria.includes(criteria)) {
    throw new Refusal(`${objective} shows the players' ${criteria}, which the game writes over`);
  }
  const score = findScore(scoreboard, objective, holder);
  // The game leaves the list out while it is empty; then the whole of it is new.
  file.touch("data", "PlayerScores", ...(scoreboard.PlayerScores === undefined ? [] : [`${objective} ${holder}`]));
  if (value === null) {
    if (score === undefined) {
      throw new Refusal(`${holder} has no score in ${objective}`);
    }
    scoreboard.PlayerScores = compounds(scoreboard.PlayerScores).filter((entry) => entry !== score);
  } else {
    if (!Number.isInteger(value) || value < -MOST - 1 || value > MOST) {
      throw new Refusal(`a score is a whole number from ${-MOST - 1} to ${MOST}, not ${value}`);
    }
    if (score === undefined) {
      scoreboard.PlayerScores = [...compounds(scoreboard.PlayerScores), { Name: holder, Objective: objective, Score: new Int32(value), Locked: new Int8(1) }];
    } else {
      score.Score = new Int32(value);
    }
  }
  return [{ what: `score of ${holder} in ${objective}`, read: async (from) => {
    const stored = findScore(compound((await scoreboardFile(from)).data.data), objective, holder);
    return stored === undefined ? null : numberOf(stored.Score) ?? 0;
  } }];
}

/** Splits a path as commands write it, `quests[0]."first one".done`, into names and places in lists. */
export function parsePath(path: string): (string | number)[] {
  if (path.startsWith(".")) {
    throw new Refusal(`${path} starts with a dot and no name before it`);
  }
  const parts: (string | number)[] = [];
  const pattern = /\[(-?\d+)\]|(?:^|\.)(?:("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([^\s."'[\]{}]+))/y;
  while (pattern.lastIndex < path.length) {
    const match = pattern.exec(path);
    if (match === null) {
      throw new Refusal(`${path} isn't a path of names and list places, such as quests[0].done`);
    }
    parts.push(match[1] !== undefined ? Number(match[1]) : match[3] ?? parseValue(match[2]!) as string);
  }
  if (parts.length === 0) {
    throw new Refusal("say which value in the storage: its path");
  }
  return parts;
}

function step(tag: Tag | undefined, part: string | number): Tag | undefined {
  if (typeof part === "number") {
    return Array.isArray(tag) ? tag.at(part) as Tag | undefined : undefined;
  }
  return isCompound(tag) && Object.hasOwn(tag, part) ? tag[part] : undefined;
}

function storageOf(contents: CompoundTag, name: string): CompoundTag | undefined {
  return Object.hasOwn(contents, name) ? compound(contents[name]) : undefined;
}

/** Sets one value in a command storage, or takes it away with null. */
export async function setStorage(world: World, storage: string, path: string, value: string | null): Promise<Reading[]> {
  const id = fullId(storage);
  const [namespace, name] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (!/^[a-z0-9_.-]+$/.test(namespace) || /^\.+$/.test(namespace)) {
    throw new Refusal(`${storage} isn't the name of a storage, such as pack:progress`);
  }
  const file = await world.file(storagePath(world, namespace));
  const root = file === undefined ? undefined : storageOf(compound(compound(file.data.data).contents), name);
  if (file === undefined || root === undefined) {
    throw new Refusal(`${world.name} has no storage ${id}; storages lists them`);
  }
  const parts = parsePath(path);
  const last = parts.at(-1)!;
  const holder = parts.slice(0, -1).reduce<Tag | undefined>(step, root);
  const there = step(holder, last);
  const isPlace = typeof last === "number" ? there !== undefined : isCompound(holder);
  if (!isPlace || (value === null && there === undefined)) {
    throw new Refusal(`${id} has nothing at ${path}`);
  }
  if (typeof last === "number") {
    const list = holder as Tag[];
    const at = last < 0 ? list.length + last : last;
    if (value === null) {
      list.splice(at, 1);
    } else {
      const wanted = parseValue(value);
      if (getTagType(wanted) !== getTagType(list[at]!)) {
        throw new Refusal(`the values in this list are of one kind, such as ${valueText(list[at]!)}; ${value} is of another`);
      }
      list[at] = wanted;
    }
  } else if (value === null) {
    delete (holder as CompoundTag)[last];
  } else {
    (holder as CompoundTag)[last] = parseValue(value);
  }
  file.touch("data", "contents", name, ...topOf(parts));
  // Taking an entry out of a list moves the ones after it, so there the whole list is shown.
  const shown = value === null && typeof last === "number" ? parts.slice(0, -1) : parts;
  return [{ what: `storage ${id} ${shown === parts ? path : path.slice(0, path.lastIndexOf("["))}`, read: async (from) => {
    const stored = storageOf(compound(compound((await from.file(storagePath(from, namespace)))?.data.data).contents), name);
    const found = shown.reduce<Tag | undefined>(step, stored);
    return found === undefined ? null : valueText(found);
  } }];
}

/** The names before the first place in a list: below a list, a comparison may tell entries apart by something else. */
function topOf(parts: (string | number)[]): string[] {
  const firstPlace = parts.findIndex((part) => typeof part === "number");
  return (firstPlace < 0 ? parts : parts.slice(0, firstPlace)) as string[];
}
