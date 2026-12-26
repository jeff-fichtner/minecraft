import { createBot, type Bot } from "mineflayer";
import { GameServer } from "../../../server/game-server.mts";
import { setting } from "./settings.ts";

export const NAME = "Claude";
/** Together with what Java needs beside its heap and with this program, this stays under TAKES. */
const MEMORY = ["-Xmx500M", "-XX:MaxMetaspaceSize=160M", "-XX:ReservedCodeCacheSize=80M", "-XX:+UseSerialGC"];
const TAKES = 1000 * 1024 ** 2;

export function startWorld(folder: string, properties: Record<string, string>, goesOn = false): Promise<GameServer> {
  return GameServer.start({
    folder, goesOn, jar: setting("MINECRAFT_PLAY_SERVER_JAR"), javaHome: setting("JAVA_HOME"), memory: MEMORY, takes: TAKES,
    properties: { "gamemode": "survival", "difficulty": "normal", "view-distance": "7", "simulation-distance": "5", ...properties },
  });
}

export async function joinWorld(port: number): Promise<Bot> {
  const bot = createBot({ host: "127.0.0.1", port, username: NAME, auth: "offline", version: "26.1.2" });
  await new Promise<void>((done, failed) => {
    bot.once("spawn", done);
    bot.once("error", failed);
    bot.once("kicked", (why) => failed(new Error(`kicked: ${JSON.stringify(why)}`)));
  });
  await bot.waitForChunksToLoad();
  return bot;
}
