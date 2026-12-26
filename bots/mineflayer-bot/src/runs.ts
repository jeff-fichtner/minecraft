import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import type { Bot } from "mineflayer";
import { STAYS_FREE, type GameServer } from "../../../server/game-server.mts";
import { Memory } from "./memory.ts";
import { NETHER_PROOF } from "./needs.ts";
import { Player } from "./play.ts";
import { setting } from "./settings.ts";
import { joinWorld, NAME, startWorld } from "./world.ts";

const LONGEST_MINUTES = 120;
/** What the server says of a player who has been to the Nether and is back with something from there. */
const IS_BACK = `execute in minecraft:overworld if entity @a[name=${NAME},distance=0..,advancements={minecraft:story/enter_the_nether=true}] if items entity ${NAME} container.* ${NETHER_PROOF}`;
const ADVANCEMENT = /has made the advancement \[([^\]]+)\]/g;
/** What the game calls it when the server goes down or doesn't hear from the player: not something the player did. */
const SERVER_TROUBLE = /server_shutdown|disconnect\.timeout/;
const DEATH = new RegExp(`: (${NAME} (?!has |joined|left|lost|moved|was kicked)[^\\n\\r]+)`, "g");

interface Result {
  world: number;
  seed: string;
  /** Whether the player was in the Nether and came back with something from there. */
  isBack: boolean;
  /** After how many minutes it got to each step. */
  steps: Record<string, number>;
  /** Minutes played, without the time the world was closed. */
  minutes: number;
  /** How often the world was closed for want of memory and loaded again, as it was left. */
  loads: number;
  deaths: string[];
  advancements: string[];
  /** Whether something other than the player ended it, like a server that didn't start. Such a world says nothing about the player. */
  isBrokenOff: boolean;
  ended: string;
}

interface Sitting {
  isBack: boolean;
  milliseconds: number;
  said: string;
  isBrokenOff: boolean;
  /** Why it is over, or nothing when the world was closed for want of memory. */
  ended?: string;
}

/** Plays a world until the player is back from the Nether, until time runs out, or until this computer needs its memory. */
async function sit(folder: string, seed: string, known: Memory, played: number, note: (at: number, what: string, more?: Record<string, unknown>) => void): Promise<Sitting> {
  let start = Date.now();
  let server: GameServer | undefined;
  let bot: Bot | undefined;
  let watch: NodeJS.Timeout | undefined;
  let isBack = false;
  let isShort = false;
  let leave = () => {};
  /** What went wrong, and whether that was the player's own fault. */
  let problem: { what: string; isOwnFault: boolean } | undefined;
  /** A fault nobody catches is one of the player's code. It ends this world, not the run. */
  const onFault = (error: Error) => {
    problem ??= { what: error.stack ?? String(error), isOwnFault: true };
    leave();
  };
  process.on("uncaughtException", onFault);
  const time = () => played + Date.now() - start;
  try {
    const running = server = await startWorld(folder, { "level-seed": seed }, played > 0);
    start = Date.now();
    const player = bot = await joinWorld(running.port);
    let isGone = false;
    const gone = new Promise<false>((done) => {
      leave = () => {
        isGone = true;
        done(false);
      };
      player.once("end", (why) => {
        problem ??= { what: `the connection closed: ${why}`, isOwnFault: false };
        leave();
      });
    });
    player.on("kicked", (why) => {
      const what = `kicked: ${JSON.stringify(why)}`;
      problem ??= { what, isOwnFault: !SERVER_TROUBLE.test(what) };
    });
    player.on("error", (error) => note(time(), "connection error", { why: error.message }));
    // The player leaves, and loads the world again later, rather than take memory other programs on this computer need.
    watch = setInterval(() => { isShort ||= freemem() < STAYS_FREE; }, 1000);
    const isOver = () => isGone || isShort || time() > LONGEST_MINUTES * 60_000;
    // What counts is what the server knows, not what the player believes.
    const isConfirmed = async () => {
      try {
        return /Test passed/.test(await running.command(IS_BACK));
      } catch (error) {
        problem ??= { what: `the server doesn't answer: ${(error as Error).message}`, isOwnFault: false };
        leave();
        return false;
      }
    };
    const playing = new Player(player, known, (what, more) => note(time(), what, more), isOver).play(isConfirmed);
    playing.catch((error: Error) => { problem ??= { what: error.stack ?? String(error), isOwnFault: true }; });
    isBack = await Promise.race([playing, gone]);
  } catch (error) {
    problem ??= { what: (error as Error).stack ?? String(error), isOwnFault: false };
  } finally {
    clearInterval(watch);
  }
  const milliseconds = server === undefined ? 0 : Date.now() - start;
  const ended = isBack ? "back from the Nether" : problem?.what ?? (isShort ? undefined : "time ran out");
  bot?.quit();
  await server?.stop();
  process.off("uncaughtException", onFault);
  return { isBack, milliseconds, said: server?.output ?? "", isBrokenOff: !isBack && problem?.isOwnFault === false, ...(ended === undefined ? {} : { ended }) };
}

const minutesOf = (milliseconds: number) => Math.round(milliseconds / 6000) / 10;
const happened = (said: string) => ({
  deaths: [...said.matchAll(DEATH)].map(([, how]) => how!),
  advancements: [...said.matchAll(ADVANCEMENT)].map(([, what]) => what!),
});

/** One new world, played as an ordinary player from an empty inventory. The seed is written down but not told to the player. */
async function playWorld(run: string, world: number, seed: string): Promise<Result> {
  const note = (at: number, what: string, more: Record<string, unknown> = {}) => {
    appendFileSync(join(run, `world-${world}.jsonl`), `${JSON.stringify({ seconds: Math.round(at / 1000), what, ...more })}\n`);
  };
  note(0, "new world", { seed });
  const known = new Memory();
  let played = 0;
  let said = "";
  for (let loads = 0; ; loads += 1) {
    const { isBack, isBrokenOff, ended: why, ...sitting } = await sit(join(run, `world-${world}`), seed, known, played, note);
    played += sitting.milliseconds;
    said += sitting.said;
    const ended = why ?? (played >= LONGEST_MINUTES * 60_000 ? "time ran out" : undefined);
    if (ended !== undefined) {
      writeFileSync(join(run, `world-${world}-server.log`), said);
      return { world, seed, loads, isBack, steps: stepsOf(notesOf(run, world)), minutes: minutesOf(played), isBrokenOff, ended, ...happened(said) };
    }
    note(played, "closed for want of memory");
    console.log(`world ${world}: closed for want of memory`);
  }
}

interface Noted {
  seconds: number;
  what: string;
  seed?: string;
  step?: string;
}

const notesOf = (run: string, world: number) =>
  readFileSync(join(run, `world-${world}.jsonl`), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Noted);
const stepsOf = (notes: Noted[]) =>
  Object.fromEntries(notes.filter(({ what }) => what === "reached").map(({ step, seconds }) => [step!, minutesOf(seconds * 1000)]));

/** What there is to know about a world this program was stopped in the middle of. */
function leftBehind(run: string, world: number): Result {
  const notes = notesOf(run, world);
  const log = join(run, `world-${world}`, "logs", "latest.log");
  return {
    world, seed: notes[0]!.seed!, isBack: false, steps: stepsOf(notes), minutes: minutesOf(notes.at(-1)!.seconds * 1000),
    loads: notes.filter(({ what }) => what === "closed for want of memory").length,
    isBrokenOff: true, ended: "the program was stopped", ...happened(existsSync(log) ? readFileSync(log, "utf8") : ""),
  };
}

const [name, count, ...seeds] = process.argv.slice(2);
if (name === undefined || !/^\d+$/.test(count ?? "")) {
  throw new Error("Usage: npm run play -- <name of the run> <number of worlds> [seeds]. With 0 worlds it only adds up what is there.");
}
// A setting that is missing stops the run here, not each of its worlds.
["MINECRAFT_PLAY_SERVER_JAR", "JAVA_HOME"].forEach(setting);
const run = join(setting("MINECRAFT_RUNS"), name);
const list = join(run, "results.json");
mkdirSync(run, { recursive: true });
/** A run started again under the same name gets more worlds. Every world that was begun is in its results. */
const results: Result[] = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) as Result[] : [];
const add = (result: Result) => {
  results.push(result);
  writeFileSync(list, JSON.stringify(results, null, 2));
  const got = result.isBack ? "to the Nether and back" : result.isBrokenOff ? "broken off" : `got to ${Object.keys(result.steps).at(-1) ?? "nothing"}`;
  console.log(`world ${result.world}: ${got} after ${result.minutes} minutes, ${result.deaths.length} deaths, ${result.loads} loads; ${result.ended}`);
};
let world = 1;
for (; existsSync(join(run, `world-${world}.jsonl`)); world += 1) {
  if (!results.some((result) => result.world === world)) {
    add(leftBehind(run, world));
  }
}
const first = world;
for (let left = Number(count); left > 0; left -= 1, world += 1) {
  const result = await playWorld(run, world, seeds.shift() ?? String(randomBytes(6).readUIntBE(0, 6)));
  add(result);
  if (world === first && result.isBrokenOff && result.minutes === 0) {
    throw new Error("the server doesn't start");
  }
}
const brokenOff = results.filter((result) => result.isBrokenOff).length;
console.log(`${results.filter(({ isBack }) => isBack).length} of ${results.length - brokenOff}, and ${brokenOff} broken off`);
process.exit(0);
