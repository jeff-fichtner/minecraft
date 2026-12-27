import { createBot, type Bot } from "mineflayer";
import type { Registry } from "prismarine-registry";
import { GameServer } from "../../../server/game-server.mts";
import { setting } from "./settings.ts";
import { NETHER_ROCK } from "./needs.ts";

export const NAME = "Claude";
/** Together with what Java needs beside its heap and with this program, this stays under TAKES. */
const MEMORY = ["-Xmx600M", "-XX:MaxMetaspaceSize=160M", "-XX:ReservedCodeCacheSize=80M", "-XX:+UseSerialGC"];
const LONGEST_JOIN = 120;
const TAKES = 1000 * 1024 ** 2;

export function startWorld(folder: string, properties: Record<string, string>, goesOn = false): Promise<GameServer> {
  return GameServer.start({
    folder, goesOn, jar: setting("MINECRAFT_PLAY_SERVER_JAR"), javaHome: setting("JAVA_HOME"), memory: MEMORY, takes: TAKES,
    properties: { "gamemode": "survival", "difficulty": "normal", "view-distance": "7", "simulation-distance": "5", ...properties },
  });
}

/**
 * The library's data files ores and obsidian under the tools that are too weak for them, and then digs them as slowly as by
 * hand. In the game a pickaxe that gets something out of a block digs it at its full speed.
 */
export function correctOres(registry: Registry): void {
  const pickaxes = new Set(registry.itemsArray.filter(({ name }) => name.endsWith("_pickaxe")).map(({ id }) => String(id)));
  for (const block of registry.blocksArray) {
    if (block.material?.startsWith("incorrect_for_") === true && Object.keys(block.harvestTools ?? {}).every((tool) => pickaxes.has(tool))) {
      block.material = "mineable/pickaxe";
    }
  }
}

/** What the server says about the light in a column of blocks: half a byte for each block, in sections. */
export interface Light {
  skyLight: number[][];
  blockLight: number[][];
}

/**
 * The library reads the light in groups of eight bytes from the wrong end, so that each row of blocks gets the light of its
 * mirror image. The bytes are turned round before it gets them.
 */
export function correctLight({ skyLight, blockLight }: Light): void {
  for (const section of [...skyLight, ...blockLight]) {
    for (let start = 0; start < section.length; start += 8) {
      section.splice(start, 8, ...section.slice(start, start + 8).reverse());
    }
  }
}

export async function joinWorld(port: number): Promise<Bot> {
  const bot = createBot({ host: "127.0.0.1", port, username: NAME, auth: "offline", version: "26.1.2" });
  for (const packet of ["map_chunk", "update_light"]) {
    bot._client.prependListener(packet, correctLight);
  }
  const problem = new Promise<never>((_, failed) => {
    bot.once("error", failed);
    bot.once("kicked", (why) => failed(new Error(`kicked: ${JSON.stringify(why)}`)));
    bot.once("end", (why) => failed(new Error(`the connection closed: ${why}`)));
    setTimeout(() => failed(new Error(`the player isn't in the world after ${LONGEST_JOIN} seconds`)), LONGEST_JOIN * 1000).unref();
  });
  // After joining nobody waits for it any more.
  problem.catch(() => {});
  try {
    await Promise.race([new Promise<void>((done) => bot.once("spawn", done)), problem]);
    correctOres(bot.registry);
    await Promise.race([bot.waitForChunksToLoad(), problem]);
  } catch (error) {
    bot.quit();
    throw error;
  }
  return bot;
}

/** Whether the server says that the player has been to the Nether and is back with a piece of it. */
export async function isBackFromTheNether(server: GameServer): Promise<boolean> {
  const isThere = `execute in minecraft:overworld if entity @a[name=${NAME},distance=0..,advancements={minecraft:story/enter_the_nether=true}]`;
  for (const rock of NETHER_ROCK) {
    if (/Test passed/.test(await server.command(`${isThere} if items entity ${NAME} container.* ${rock}`))) {
      return true;
    }
  }
  return false;
}
