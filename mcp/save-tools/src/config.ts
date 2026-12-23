import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

/** Every value is required: none has a default. */
export interface Config {
  /** The folders worlds are read from. Nothing is written there. */
  worlds: string[];
  /** The folder changed copies are written to. */
  copies: string;
  /** The file with the game's own blocks, items and rules. */
  gameData: string;
}

/** What lies in a game's own folder, in a Prism instance, in a server's folder, or in a world. */
const GAME_FILES = ["options.txt", "instance.cfg", "server.properties", "level.dat"];

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is not set`);
  }
  return value.trim();
}

function realFolder(name: string, folder: string): string {
  if (statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`${name} is not a folder: ${folder}`);
  }
  return realpathSync.native(folder);
}

export function isInside(folder: string, outer: string): boolean {
  const path = relative(outer, folder);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

function gameFolderAround(folder: string): string | undefined {
  for (let at = folder; ; at = dirname(at)) {
    if (GAME_FILES.some((file) => existsSync(join(at, file)))) {
      return at;
    }
    if (at === dirname(at)) {
      return undefined;
    }
  }
}

/** Reads the configuration from the environment and fails on the first value missing or wrong. */
export function loadConfig(): Config {
  if (process.platform !== "win32") {
    throw new Error("these tools run on Windows only: elsewhere they can't tell whether the game has a world open");
  }
  const worlds = required("MINECRAFT_WORLDS").split(";").map((folder) => folder.trim()).filter((folder) => folder !== "")
    .map((folder) => realFolder("MINECRAFT_WORLDS", folder));
  if (worlds.length === 0) {
    throw new Error("MINECRAFT_WORLDS names no folder");
  }
  const copies = realFolder("MINECRAFT_WORLD_COPIES", required("MINECRAFT_WORLD_COPIES"));
  const outer = worlds.find((folder) => isInside(copies, folder));
  if (outer !== undefined) {
    throw new Error(`MINECRAFT_WORLD_COPIES is in a folder worlds are read from: ${copies}`);
  }
  const game = gameFolderAround(copies);
  if (game !== undefined) {
    throw new Error(`MINECRAFT_WORLD_COPIES is in a game's own folder or in a world: ${game}`);
  }
  const gameData = required("MINECRAFT_GAME_DATA");
  if (statSync(gameData, { throwIfNoEntry: false })?.isFile() !== true) {
    throw new Error(`MINECRAFT_GAME_DATA is not a file: ${gameData}`);
  }
  return { worlds, copies, gameData };
}
