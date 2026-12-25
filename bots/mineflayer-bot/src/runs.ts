import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBot, type Bot } from "mineflayer";
import { GameServer } from "../../../server/game-server.mts";
import { Player } from "./play.ts";
import { setting } from "./settings.ts";

const NAME = "Claude";
const LONGEST_MINUTES = 30;
/** Together with what Java needs beside its heap and with this program, this stays under TAKES. */
const MEMORY = ["-Xmx450M", "-XX:MaxMetaspaceSize=160M", "-XX:ReservedCodeCacheSize=80M", "-XX:+UseSerialGC"];
const TAKES = 900 * 1024 ** 2;
const ADVANCEMENT = /\[(\d\d:\d\d:\d\d)\].*has made the advancement \[([^\]]+)\]/g;
const DEATH = new RegExp(`: (${NAME} (?!has |joined|left|lost|moved)[^\\n\\r]+)`, "g");

interface Result {
  world: number;
  seed: string;
  gotIron: boolean;
  minutes: number;
  deaths: string[];
  advancements: string[];
  health: number;
  food: number;
  ended: string;
}

async function joinWorld(port: number): Promise<Bot> {
  const bot = createBot({ host: "127.0.0.1", port, username: NAME, auth: "offline", version: "26.1.2", viewDistance: "normal" });
  await new Promise<void>((done, failed) => {
    bot.once("spawn", done);
    bot.once("error", failed);
    bot.once("kicked", (why) => failed(new Error(`kicked: ${JSON.stringify(why)}`)));
  });
  await bot.waitForChunksToLoad();
  return bot;
}

/** One new world, played as an ordinary player from an empty inventory. The seed is written down but not told to the player. */
async function playWorld(run: string, world: number, seed: string): Promise<Result> {
  const log = join(run, `world-${world}.jsonl`);
  const server = await GameServer.start({
    folder: join(run, `world-${world}`), jar: setting("MINECRAFT_PLAY_SERVER_JAR"), javaHome: setting("JAVA_HOME"), memory: MEMORY, takes: TAKES,
    properties: { "level-seed": seed, "gamemode": "survival", "difficulty": "normal", "view-distance": "6", "simulation-distance": "5" },
  });
  console.log(`world ${world}: the server is process ${server.processId}`);
  const start = Date.now();
  let ended = "time ran out";
  let gotIron = false;
  let bot: Bot | undefined;
  try {
    const player = bot = await joinWorld(server.port);
    let isGone = false;
    player.on("kicked", (why) => { ended = `kicked: ${JSON.stringify(why)}`; });
    player.on("end", () => { isGone = true; });
    player.on("error", (error) => { ended = error.message; });
    const note = (what: string, more: Record<string, unknown> = {}) => {
      appendFileSync(log, `${JSON.stringify({ seconds: Math.round((Date.now() - start) / 1000), what, ...more })}\n`);
    };
    const isOver = () => isGone || Date.now() - start > LONGEST_MINUTES * 60_000;
    if (await new Player(player, note).play(isOver)) {
      // What counts is what the server knows, not what the player believes.
      gotIron = /Test passed/.test(await server.command(`execute if items entity ${NAME} container.* iron_pickaxe`));
      ended = "iron pickaxe";
    }
  } catch (error) {
    ended = (error as Error).stack ?? String(error);
  } finally {
    bot?.quit();
    await server.stop();
  }
  writeFileSync(join(run, `world-${world}-server.log`), server.output);
  return {
    world, seed, gotIron, minutes: Math.round((Date.now() - start) / 6000) / 10, ended,
    deaths: [...server.output.matchAll(DEATH)].map(([, how]) => how!),
    advancements: [...server.output.matchAll(ADVANCEMENT)].map(([, at, what]) => `${at} ${what}`),
    health: bot?.health ?? 0, food: bot?.food ?? 0,
  };
}

const [name, count, ...seeds] = process.argv.slice(2);
if (name === undefined || !(Number(count) > 0)) {
  throw new Error("Usage: npm run play -- <name of the run> <number of worlds> [seeds]");
}
const run = join(setting("MINECRAFT_RUNS"), name);
mkdirSync(run, { recursive: false });
const results: Result[] = [];
for (let world = 1; world <= Number(count); world += 1) {
  const result = await playWorld(run, world, seeds[world - 1] ?? String(randomBytes(6).readUIntBE(0, 6)));
  results.push(result);
  writeFileSync(join(run, "results.json"), JSON.stringify(results, null, 2));
  console.log(`world ${world}: ${result.gotIron ? "iron pickaxe" : "no iron pickaxe"} after ${result.minutes} minutes, ${result.deaths.length} deaths; ${result.ended}`);
}
console.log(`${results.filter(({ gotIron }) => gotIron).length} of ${results.length}`);
process.exit(0);
