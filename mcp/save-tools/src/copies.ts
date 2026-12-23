import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isInside, type Config } from "./config.ts";
import { fillBlocks, setContainerSlot } from "./edit/blocks.ts";
import { setHealth, setPlace, setPlayerSlot, setXp, type PlaceEdit } from "./edit/player.ts";
import { setScore, setStorage } from "./edit/progress.ts";
import type { Change, Reading } from "./edit/reading.ts";
import { setDifficulty, setRule, setTime, setWeather } from "./edit/settings.ts";
import { fullId, type GameData } from "./game-data.ts";
import type { ItemEdit } from "./items.ts";
import { Refusal } from "./refusal.ts";
import { areaOf } from "./world/area.ts";
import type { Position } from "./world/blocks.ts";
import { differences, isTouched } from "./world/compare.ts";
import { eraseLight, lightPaths, needsErasing } from "./world/light.ts";
import { isOpenInGame, LOCK, refuseIfOpen } from "./world/lock.ts";
import { packFile, readTree, text, unpackFile, writeTree, type CompoundTag } from "./world/nbt.ts";
import { readTreeToWrite } from "./world/unchanged.ts";
import { OVERWORLD, World, type Path, type RegionFile } from "./world/world.ts";

type InDimension = { dimension?: string | undefined };
type OfPlayer = { player?: string | undefined };

export type Edit =
  | { edit: "rule"; rule: string; value: boolean | number }
  | { edit: "time"; ticks: number; clock?: string | undefined }
  | { edit: "weather"; weather: "clear" | "rain" | "thunder"; ticks: number }
  | { edit: "difficulty"; difficulty: "peaceful" | "easy" | "normal" | "hard" }
  | { edit: "player_slot"; slot: string } & OfPlayer & ItemEdit
  | { edit: "player_xp"; level?: number | undefined; progress?: number | undefined } & OfPlayer
  | { edit: "player_health"; health: number } & OfPlayer
  | { edit: "player_place" } & OfPlayer & PlaceEdit
  | { edit: "container_slot"; slot: number } & Position & InDimension & ItemEdit
  | { edit: "score"; objective: string; holder: string; value: number | null }
  | { edit: "storage"; storage: string; path: string; value: string | null }
  | { edit: "blocks"; from: Position; to: Position; block: string } & InDimension;

/** How the folder of a copy begins while it is made. One that stays behind, from a stop halfway, is not listed. */
const UNFINISHED = ".unfinished-";

export interface WorldEntry {
  world: string;
  isCopy: boolean;
  isOpenInGame: boolean;
  changed: string;
}

export function listWorlds(config: Config): WorldEntry[] {
  return [...config.worlds, config.copies].flatMap((folder) => readdirSync(folder)
    .filter((name) => !name.startsWith(UNFINISHED))
    .map((name) => join(folder, name))
    .filter((world) => existsSync(join(world, "level.dat")))
    .map((world) => ({
      world,
      isCopy: folder === config.copies,
      isOpenInGame: isOpenInGame(world),
      changed: statSync(join(world, "level.dat")).mtime.toISOString(),
    })));
}

/** Opens one of the worlds in the list, by its folder. */
export async function openWorld(config: Config, data: GameData, world: string): Promise<World> {
  if (!listWorlds(config).some((entry) => entry.world === world)) {
    throw new Refusal(`there is no world ${world}; list_worlds gives the folders`);
  }
  return await World.open(world, data);
}

const inDimension = ({ dimension }: InDimension) => fullId(dimension ?? OVERWORLD);

async function applyEdit(world: World, data: GameData, edit: Edit): Promise<Reading[]> {
  switch (edit.edit) {
    case "rule":
      return await setRule(world, data, edit.rule, edit.value);
    case "time":
      return await setTime(world, edit.clock ?? OVERWORLD, edit.ticks);
    case "weather":
      return await setWeather(world, edit.weather, edit.ticks);
    case "difficulty":
      return await setDifficulty(world, edit.difficulty);
    case "player_slot":
      return await setPlayerSlot(world, data, edit.player, edit.slot, edit);
    case "player_xp":
      return await setXp(world, edit.player, edit.level, edit.progress);
    case "player_health":
      return await setHealth(world, edit.player, edit.health);
    case "player_place":
      return await setPlace(world, edit.player, edit);
    case "container_slot":
      return await setContainerSlot(world, data, inDimension(edit), edit, edit.slot, edit);
    case "score":
      return await setScore(world, data, edit.objective, edit.holder, edit.value);
    case "storage":
      return await setStorage(world, edit.storage, edit.path, edit.value);
    case "blocks":
      return await fillBlocks(world, data, inDimension(edit), areaOf(edit.from, edit.to), edit.block);
  }
}

/** The files of a world, but for the lock the game makes anew. A link would lead out of the world, so none is followed. */
function filesOf(world: string): string[] {
  const entries = readdirSync(world, { recursive: true, withFileTypes: true });
  const link = entries.find((entry) => entry.isSymbolicLink());
  if (link !== undefined) {
    throw new Refusal(`${join(link.parentPath, link.name)} is a link to somewhere else, so the world can't be copied whole`);
  }
  return entries.filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(world.length + 1).replaceAll("\\", "/"))
    .filter((path) => path !== LOCK);
}

/** What is kept of a region file once it is written: where it lies, and what the edits said they touch in each chunk. */
interface WrittenRegion extends Pick<RegionFile, "dimension" | "kind" | "path"> {
  touched: Map<number, Path[]>;
}

/** Every region file that may have to be written again: those with changed chunks, and all of a dimension that gets new light. */
async function* changedRegions(world: World): AsyncGenerator<RegionFile> {
  const changed = world.regions.filter((file) => [...file.chunks.values()].some((chunk) => chunk.touched.length > 0));
  yield* changed;
  for (const dimension of world.relight) {
    for (const { x, z } of await world.regionPlaces(dimension, "region")) {
      const file = (await world.readRegion(dimension, "region", x, z))!;
      if (!changed.some(({ path }) => path === file.path)) {
        yield file;
      }
    }
  }
}

/**
 * Puts the changed chunks into their region, and erases the light of every chunk where the game is to make it anew. Gives
 * nothing when no chunk changes.
 */
async function packRegion(world: World, file: RegionFile): Promise<Buffer | undefined> {
  let isChangedAtAll = false;
  const isRelit = file.kind === "region" && world.relight.has(file.dimension);
  for (const index of file.region.indexes) {
    const chunk = file.chunks.get(index);
    const isChanged = chunk !== undefined && chunk.touched.length > 0;
    if (!isChanged && !(isRelit && needsErasing(file.region.bytes(index)!))) {
      continue;
    }
    const tree = isChanged ? chunk.tree : await readTreeToWrite(file.region.bytes(index)!, `chunk ${index} of ${file.path}`);
    if (isRelit) {
      eraseLight(tree.data);
    }
    file.region.set(index, await writeTree(tree));
    isChangedAtAll = true;
  }
  return isChangedAtAll ? file.region.toFile() : undefined;
}

function refuseStrays(name: string, before: CompoundTag, after: CompoundTag, touched: Path[]): number {
  let count = 0;
  for (const path of differences(before, after)) {
    if (!isTouched(path, touched)) {
      throw new Error(`the edit changed more than it should, so the copy is taken away again: ${name}, ${path.join(" / ")}`);
    }
    count += 1;
  }
  return count;
}

/** Counts the changed chunks of a region file, and stops at a change no edit said it makes. */
async function compareRegions(world: World, copy: World, file: WrittenRegion): Promise<number> {
  const places = /r\.(-?\d+)\.(-?\d+)\.mca$/.exec(file.path)!;
  const [x, z] = [Number(places[1]), Number(places[2])];
  const before = (await world.readRegion(file.dimension, file.kind, x, z))!.region;
  const after = (await copy.readRegion(file.dimension, file.kind, x, z))!.region;
  if (before.indexes.length !== after.indexes.length) {
    throw new Error(`${file.path} doesn't have the chunks it had, so the copy is taken away again`);
  }
  let changed = 0;
  for (const index of before.indexes) {
    const [first, second] = [before.stored(index)!, after.stored(index)];
    if (second !== undefined && first.data.equals(second.data) && first.packing === second.packing && first.time === second.time) {
      continue;
    }
    const touched = [...file.touched.get(index) ?? []];
    const [from, to] = [(await readTree(before.bytes(index)!)).data, (await readTree(after.bytes(index)!)).data];
    if (file.kind === "region" && world.relight.has(file.dimension)) {
      touched.push(...lightPaths(from));
    }
    changed += Math.min(1, refuseStrays(`${file.path}, chunk ${index}`, from, to, touched));
  }
  return changed;
}

export interface EditedWorld {
  copy: string;
  changes: Change[];
  filesChanged: string[];
  chunksChanged: number;
  filesUnchanged: number;
}

function newFolder(config: Config, name: string): string {
  if (/[<>:"/\\|?*\x00-\x1f]/.test(name) || /^\.|[. ]$/.test(name) || name === "" || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) {
    throw new Refusal(`"${name}" can't be the name of a folder on Windows`);
  }
  const copy = join(config.copies, name);
  if (existsSync(copy)) {
    throw new Refusal(`there already is a ${name} in ${config.copies}; take another name`);
  }
  return copy;
}

/**
 * Makes the edits in a copy of a world and gives the copy its name. The copy is read back: it stays only when nothing
 * differs from the world outside what the edits said they touch.
 */
export async function editWorld(config: Config, data: GameData, folder: string, name: string, edits: Edit[]): Promise<EditedWorld> {
  const copyFolder = newFolder(config, name);
  const world = await openWorld(config, data, folder);
  if (!world.canBeEdited) {
    throw new Refusal(`${world.name} is from Minecraft ${world.version} and only ${data.version} worlds are edited; it can be read`);
  }
  const readings = new Map<string, Reading>();
  for (const edit of edits) {
    for (const reading of await applyEdit(world, data, edit)) {
      readings.set(reading.what, reading);
    }
  }
  const original = await World.open(folder, data);
  const planned = await valuesOf(readings, world);
  const before = await valuesOf(readings, original);
  if (isDeepStrictEqual(planned, before)) {
    throw new Refusal("the world already is that way, so there is no copy to make");
  }
  world.settings.LevelName = name;
  world.level.touch("Data", "LevelName");

  world.refuseOlderParts();
  const paths = filesOf(folder);
  const unfinished = mkdtempSync(join(config.copies, UNFINISHED));
  try {
    const written = new Set<string>();
    const regions: WrittenRegion[] = [];
    for (const file of world.files.filter(({ touched }) => touched.length > 0)) {
      write(unfinished, file.name, packFile(await writeTree(file.tree), readFileSync(join(folder, file.name))));
      written.add(file.name);
    }
    for await (const file of changedRegions(world)) {
      const packed = await packRegion(world, file);
      if (packed === undefined) {
        continue;
      }
      write(unfinished, file.path, packed);
      written.add(file.path);
      regions.push({ dimension: file.dimension, kind: file.kind, path: file.path, touched: new Map([...file.chunks].map(([index, chunk]) => [index, chunk.touched])) });
    }
    for (const path of paths.filter((entry) => !written.has(entry))) {
      mkdirSync(dirname(join(unfinished, path)), { recursive: true });
      copyFileSync(join(folder, path), join(unfinished, path));
    }
    const checked = await checkCopy(world, unfinished, paths, written, regions, readings, before, planned);
    newFolder(config, name);
    renameSync(unfinished, copyFolder);
    return { copy: copyFolder, ...checked };
  } catch (error) {
    rmSync(unfinished, { recursive: true });
    throw error;
  }
}

async function valuesOf(readings: Map<string, Reading>, world: World): Promise<Map<string, unknown>> {
  const values = new Map<string, unknown>();
  for (const [what, reading] of readings) {
    values.set(what, await reading.read(world));
  }
  return values;
}

function write(folder: string, path: string, bytes: Buffer): void {
  if (!isInside(join(folder, path), folder)) {
    throw new Error(`${path} leads out of the copy`);
  }
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), bytes, { flag: "wx" });
}

async function checkCopy(
  world: World, copyFolder: string, paths: string[], written: Set<string>, regions: WrittenRegion[],
  readings: Map<string, Reading>, before: Map<string, unknown>, planned: Map<string, unknown>,
): Promise<Omit<EditedWorld, "copy">> {
  refuseIfOpen(world.folder);
  const copy = await World.open(copyFolder, world.data);
  if (!isDeepStrictEqual(filesOf(copyFolder).sort(), [...paths].sort())) {
    throw new Error("the copy doesn't have the files the world has, so it is taken away again");
  }
  const same = paths.filter((path) => !written.has(path));
  const torn = same.find((path) => !readFileSync(join(world.folder, path)).equals(readFileSync(join(copyFolder, path))));
  if (torn !== undefined) {
    throw new Error(`${torn} isn't the same in the copy, so it is taken away again`);
  }
  for (const file of world.files.filter(({ touched }) => touched.length > 0)) {
    const [from, to] = await Promise.all([world.folder, copyFolder].map(async (folder) => (await readTree(unpackFile(readFileSync(join(folder, file.name))))).data));
    refuseStrays(file.name, from!, to!, file.touched);
  }
  let chunksChanged = 0;
  for (const file of regions) {
    chunksChanged += await compareRegions(world, copy, file);
  }
  const after = await valuesOf(readings, copy);
  if (!isDeepStrictEqual(after, planned)) {
    throw new Error("the copy doesn't read back as it was edited, so it is taken away again");
  }
  const changes = [...readings.keys()].map((what) => ({ what, from: before.get(what), to: after.get(what) }));
  changes.push({ what: "the world's name", from: text((await World.open(world.folder, world.data)).settings.LevelName), to: text(copy.settings.LevelName) });
  return { changes, filesChanged: [...written], chunksChanged, filesUnchanged: same.length };
}
