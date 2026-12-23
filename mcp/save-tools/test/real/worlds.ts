import { readdirSync, statSync } from "node:fs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isOpenInGame } from "../../src/world/lock.ts";

/** The worlds in the folders MINECRAFT_TEST_WORLDS names. They are only read. */
export function testWorlds(): string[] {
  const folders = process.env.MINECRAFT_TEST_WORLDS;
  if (folders === undefined || folders.trim() === "") {
    throw new Error("MINECRAFT_TEST_WORLDS is not set");
  }
  const worlds = folders.split(";").flatMap((folder) => readdirSync(folder.trim()).map((name) => join(folder.trim(), name)))
    .filter((world) => existsSync(join(world, "level.dat")));
  const open = worlds.filter((world) => isOpenInGame(world));
  if (open.length > 0) {
    throw new Error(`the game has a world open: ${open.join(", ")}`);
  }
  return worlds;
}

export interface WorldFile {
  path: string;
  size: number;
}

/** Every file of a world the tools can write: its region files and its files of values. */
export function writableFiles(world: string): WorldFile[] {
  return readdirSync(world, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.startsWith("datapacks") && /\.(mca|dat|dat_old|nbt|dat\.\d)$/.test(path))
    .map((path) => ({ path: join(world, path), size: statSync(join(world, path)).size }));
}
