import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import type { Bot } from "mineflayer";
import { STAYS_FREE } from "../../../server/game-server.mts";
import { Player } from "./play.ts";
import { setting } from "./settings.ts";
import { joinWorld, NAME, startWorld } from "./world.ts";

const LONGEST_MINUTES = 30;
const ADVANCEMENT = /has made the advancement \[([^\]]+)\]/g;
const DEATH = new RegExp(`: (${NAME} (?!has |joined|left|lost|moved)[^\\n\\r]+)`, "g");

interface Result {
  world: number;
  seed: string;
  gotIron: boolean;
  /** Minutes played, without the time the world was closed. */
  minutes: number;
  /** How often the world was closed for want of memory and loaded again, as it was left. */
  loads: number;
  deaths: string[];
  advancements: string[];
  ended: string;
}

interface Sitting {
  gotIron: boolean;
  milliseconds: number;
  said: string;
  /** Why it is over, or nothing when the world was closed for want of memory. */
  ended?: string;
}

/** Plays a world until the iron pickaxe, until time runs out, or until this computer needs its memory. */
async function sit(folder: string, seed: string, played: number, note: (at: number, what: string, more?: Record<string, unknown>) => void): Promise<Sitting> {
  const server = await startWorld(folder, { "level-seed": seed }, played > 0);
  const start = Date.now();
  const time = () => played + Date.now() - start;
  let bot: Bot | undefined;
  let watch: NodeJS.Timeout | undefined;
  let gotIron = false;
  let isShort = false;
  let ended = "time ran out";
  try {
    const player = bot = await joinWorld(server.port);
    let isGone = false;
    player.on("kicked", (why) => { ended = `kicked: ${JSON.stringify(why)}`; });
    player.on("error", (error) => { ended = error.message; });
    player.on("end", () => { isGone = true; });
    // The player leaves, and loads the world again later, rather than take memory other programs on this computer need.
    watch = setInterval(() => {
      if (freemem() < STAYS_FREE && !isShort) {
        isShort = true;
        player.quit();
      }
    }, 1000);
    const isOver = () => isGone || time() > LONGEST_MINUTES * 60_000;
    if (await new Player(player, (what, more) => note(time(), what, more)).play(isOver)) {
      // What counts is what the server knows, not what the player believes.
      gotIron = /Test passed/.test(await server.command(`execute if items entity ${NAME} container.* iron_pickaxe`));
      ended = "iron pickaxe";
    }
  } catch (error) {
    ended = (error as Error).stack ?? String(error);
  } finally {
    clearInterval(watch);
    bot?.quit();
    await server.stop();
  }
  const sitting = { gotIron, milliseconds: Date.now() - start, said: server.output };
  return isShort && !gotIron ? sitting : { ...sitting, ended };
}

/** One new world, played as an ordinary player from an empty inventory. The seed is written down but not told to the player. */
async function playWorld(run: string, world: number, seed: string): Promise<Result> {
  const note = (at: number, what: string, more: Record<string, unknown> = {}) => {
    appendFileSync(join(run, `world-${world}.jsonl`), `${JSON.stringify({ seconds: Math.round(at / 1000), what, ...more })}\n`);
  };
  let played = 0;
  let said = "";
  for (let loads = 0; ; loads += 1) {
    const sitting = await sit(join(run, `world-${world}`), seed, played, note);
    played += sitting.milliseconds;
    said += sitting.said;
    if (sitting.ended !== undefined) {
      writeFileSync(join(run, `world-${world}-server.log`), said);
      return {
        world, seed, loads, gotIron: sitting.gotIron, minutes: Math.round(played / 6000) / 10, ended: sitting.ended,
        deaths: [...said.matchAll(DEATH)].map(([, how]) => how!),
        advancements: [...said.matchAll(ADVANCEMENT)].map(([, what]) => what!),
      };
    }
    note(played, "closed for want of memory");
    console.log(`world ${world}: closed for want of memory`);
  }
}

const [name, count, ...seeds] = process.argv.slice(2);
if (name === undefined || !(Number(count) > 0)) {
  throw new Error("Usage: npm run play -- <name of the run> <number of worlds> [seeds]");
}
const run = join(setting("MINECRAFT_RUNS"), name);
const list = join(run, "results.json");
mkdirSync(run, { recursive: true });
/** A run goes on where it stopped when it is started again under the same name. */
const results: Result[] = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) as Result[] : [];
for (let left = Number(count); left > 0; left -= 1) {
  let world = results.length + 1;
  while (existsSync(join(run, `world-${world}`))) {
    world += 1;
  }
  const result = await playWorld(run, world, seeds.shift() ?? String(randomBytes(6).readUIntBE(0, 6)));
  results.push(result);
  writeFileSync(list, JSON.stringify(results, null, 2));
  console.log(`world ${world}: ${result.gotIron ? "iron pickaxe" : "no iron pickaxe"} after ${result.minutes} minutes, ${result.deaths.length} deaths, ${result.loads} loads; ${result.ended}`);
}
console.log(`${results.filter(({ gotIron }) => gotIron).length} of ${results.length}`);
process.exit(0);
