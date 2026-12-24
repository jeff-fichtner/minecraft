import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { NBTData } from "nbtify";
import type { GameData } from "../game-data.ts";
import { Refusal } from "../refusal.ts";
import { compound, numberOf, readTree, text, unpackFile, uuidText, type CompoundTag } from "./nbt.ts";
import { refuseIfOpen } from "./lock.ts";
import { chunkIndex, Region } from "./region.ts";
import { readTreeToWrite } from "./unchanged.ts";

export type RegionKind = "region" | "entities" | "poi";

/** Where inside a tree something lies: the names, and for lists what tells an entry apart (see compare.ts). */
export type Path = string[];

/** Values that can be changed, with a note of every place an edit says it touches. */
export class Tree {
  readonly name: string;
  readonly tree: NBTData<CompoundTag>;
  readonly touched: Path[] = [];

  constructor(name: string, tree: NBTData<CompoundTag>) {
    this.name = name;
    this.tree = tree;
  }

  get data(): CompoundTag {
    return this.tree.data;
  }

  touch(...path: Path): void {
    this.touched.push(path);
  }
}

export interface RegionFile {
  dimension: string;
  kind: RegionKind;
  /** The file, from the world's folder. */
  path: string;
  region: Region;
  /** Chunks read so far, by their place. */
  chunks: Map<number, Tree>;
}

/** Minecraft 1.21.7, the oldest version whose worlds these tools were tried on. */
const OLDEST = 4438;

const OLDER_DIMENSIONS: Record<string, string> = { "minecraft:overworld": "", "minecraft:the_nether": "DIM-1", "minecraft:the_end": "DIM1" };

export const OVERWORLD = "minecraft:overworld";

/**
 * A world's folder. Minecraft 26 keeps players, dimensions and settings in folders of their own; older worlds keep them
 * elsewhere, and those are only read.
 */
export class World {
  readonly folder: string;
  readonly level: Tree;
  /** What the game's version knows, for reading blocks whose stored form leaves out what is the default. */
  readonly data: GameData;
  readonly isCurrentLayout: boolean;
  /** Dimensions in which every chunk's light is to be worked out again by the game. */
  readonly relight = new Set<string>();
  readonly #files = new Map<string, Tree | undefined>();
  readonly #regions = new Map<string, RegionFile | undefined>();

  private constructor(folder: string, level: Tree, data: GameData) {
    this.folder = folder;
    this.data = data;
    this.level = level;
    this.isCurrentLayout = existsSync(join(folder, "data", "minecraft"));
    this.#files.set(level.name, level);
  }

  static async open(folder: string, data: GameData): Promise<World> {
    refuseIfOpen(folder);
    const file = join(folder, "level.dat");
    if (!existsSync(file)) {
      throw new Refusal(`${folder} is not a world: it has no level.dat`);
    }
    const world = new World(folder, new Tree("level.dat", await readTreeToWrite(unpackFile(readFileSync(file)), "level.dat")), data);
    if (world.dataVersion < OLDEST) {
      throw new Refusal(`${world.name} is from Minecraft ${world.version}; worlds from before 1.21.7 keep things in forms these tools don't read`);
    }
    return world;
  }

  get name(): string {
    return basename(this.folder);
  }

  get settings(): CompoundTag {
    return compound(this.level.data.Data);
  }

  get dataVersion(): number {
    return numberOf(this.settings.DataVersion) ?? 0;
  }

  get version(): string {
    return text(compound(this.settings.Version).Name) ?? `data version ${this.dataVersion}`;
  }

  /** Only worlds of the version the game data is from are edited: another version may keep the same thing in another form. */
  get canBeEdited(): boolean {
    return this.isCurrentLayout && this.dataVersion === this.data.dataVersion;
  }

  /** The files read so far, for writing them again. */
  get files(): Tree[] {
    return [...this.#files.values()].filter((file) => file !== undefined);
  }

  get regions(): RegionFile[] {
    return [...this.#regions.values()].filter((file) => file !== undefined);
  }

  /**
   * Refuses edits in what an older version stored: a world that was updated keeps old players and chunks as they were until
   * they are loaded, and the game would change the edited form once more.
   */
  refuseOlderParts(): void {
    const parts = [...this.files.filter((file) => file !== this.level), ...this.regions.flatMap(({ chunks }) => [...chunks.values()])];
    for (const { name, data, touched } of parts) {
      if (touched.length > 0 && numberOf(data.DataVersion) !== this.data.dataVersion) {
        throw new Refusal(`${name} still holds what the edit changes as another Minecraft version stored it; load that part in the game first`);
      }
    }
  }

  /** A .dat file, by its path from the world's folder. */
  async file(path: string): Promise<Tree | undefined> {
    if (!this.#files.has(path)) {
      const file = join(this.folder, path);
      this.#files.set(path, existsSync(file) ? new Tree(path, await readTreeToWrite(unpackFile(readFileSync(file)), path)) : undefined);
    }
    return this.#files.get(path);
  }

  async required(path: string): Promise<Tree> {
    const file = await this.file(path);
    if (file === undefined) {
      throw new Refusal(`${this.name} has no ${path}`);
    }
    return file;
  }

  /** One of the game's own files of values for the whole world, such as `weather`. */
  dataPath(name: string): string {
    return this.isCurrentLayout ? `data/minecraft/${name}.dat` : `data/${name}.dat`;
  }

  get playerFolder(): string {
    return this.isCurrentLayout ? "players/data" : "playerdata";
  }

  /** The players the world keeps, by id. */
  get players(): string[] {
    const folder = join(this.folder, this.playerFolder);
    return existsSync(folder) ? readdirSync(folder).filter((file) => /^[0-9a-f-]{36}\.dat$/.test(file)).map((file) => file.slice(0, -4)) : [];
  }

  /** The player who gets this world when it is opened in single-player. */
  get owner(): string | undefined {
    return uuidText(this.settings.singleplayer_uuid) ?? uuidText(compound(this.settings.Player).UUID);
  }

  async generation(): Promise<CompoundTag> {
    const file = this.isCurrentLayout ? await this.file("data/minecraft/world_gen_settings.dat") : undefined;
    return file === undefined ? compound(this.settings.WorldGenSettings) : compound(file.data.data);
  }

  async dimensions(): Promise<string[]> {
    return Object.keys(compound((await this.generation()).dimensions));
  }

  async #dimensionFolder(dimension: string): Promise<string> {
    const known = await this.dimensions();
    if (!known.includes(dimension)) {
      throw new Refusal(`${this.name} has no dimension ${dimension}; it has ${known.join(", ")}`);
    }
    if (!this.isCurrentLayout && Object.hasOwn(OLDER_DIMENSIONS, dimension)) {
      return OLDER_DIMENSIONS[dimension]!;
    }
    return `dimensions/${dimension.replace(":", "/")}`;
  }

  async regionPath(dimension: string, kind: RegionKind): Promise<string> {
    const folder = await this.#dimensionFolder(dimension);
    return folder === "" ? kind : `${folder}/${kind}`;
  }

  /** The region files a dimension has of a kind, as numbers. */
  async regionPlaces(dimension: string, kind: RegionKind): Promise<{ x: number; z: number }[]> {
    const folder = join(this.folder, await this.regionPath(dimension, kind));
    if (!existsSync(folder)) {
      return [];
    }
    return readdirSync(folder).flatMap((file) => {
      const parts = /^r\.(-?\d+)\.(-?\d+)\.mca$/.exec(file);
      return parts === null ? [] : [{ x: Number(parts[1]), z: Number(parts[2]) }];
    });
  }

  /** Reads a region file without keeping it. */
  async readRegion(dimension: string, kind: RegionKind, regionX: number, regionZ: number): Promise<RegionFile | undefined> {
    const folder = await this.regionPath(dimension, kind);
    const path = `${folder}/r.${regionX}.${regionZ}.mca`;
    const file = join(this.folder, path);
    if (!existsSync(file)) {
      return undefined;
    }
    const outside = (index: number) => {
      const name = `c.${regionX * 32 + (index & 31)}.${regionZ * 32 + (index >> 5)}.mcc`;
      return readFileSync(join(this.folder, folder, name));
    };
    return { dimension, kind, path, region: new Region(readFileSync(file), path, outside), chunks: new Map() };
  }

  async #regionOf(dimension: string, kind: RegionKind, chunkX: number, chunkZ: number): Promise<RegionFile | undefined> {
    const [regionX, regionZ] = [chunkX >> 5, chunkZ >> 5];
    const key = `${dimension} ${kind} ${regionX} ${regionZ}`;
    if (!this.#regions.has(key)) {
      this.#regions.set(key, await this.readRegion(dimension, kind, regionX, regionZ));
    }
    return this.#regions.get(key);
  }

  /** A chunk to look at. It isn't kept. */
  async lookAtChunk(dimension: string, kind: RegionKind, chunkX: number, chunkZ: number): Promise<CompoundTag | undefined> {
    const file = await this.#regionOf(dimension, kind, chunkX, chunkZ);
    const index = chunkIndex(chunkX, chunkZ);
    const bytes = file?.chunks.has(index) === false ? file.region.bytes(index) : undefined;
    return bytes === undefined ? file?.chunks.get(index)?.data : (await readTree(bytes)).data;
  }

  /** A chunk that may be changed. It is kept until the world is written. */
  async chunk(dimension: string, kind: RegionKind, chunkX: number, chunkZ: number): Promise<Tree | undefined> {
    const file = await this.#regionOf(dimension, kind, chunkX, chunkZ);
    const index = chunkIndex(chunkX, chunkZ);
    if (file !== undefined && !file.chunks.has(index)) {
      const bytes = file.region.bytes(index);
      if (bytes !== undefined) {
        file.chunks.set(index, new Tree(file.path, await readTreeToWrite(bytes, `chunk ${chunkX}, ${chunkZ} of ${dimension}`)));
      }
    }
    return file?.chunks.get(index);
  }
}
