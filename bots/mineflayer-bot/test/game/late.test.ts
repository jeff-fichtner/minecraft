import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Bot } from "mineflayer";
import { Memory } from "../../src/memory.ts";
import { Player } from "../../src/play.ts";
import { joinWorld, NAME, startWorld } from "../../src/world.ts";
import type { GameServer } from "../../../../server/game-server.mts";

const MINUTES = 60_000;
const READY = [
  "diamond_pickaxe", "stone_sword", "bucket 1", "water_bucket", "flint_and_steel", "iron_chestplate", "iron_leggings", "iron_helmet",
  "iron_boots", "shield", "cobblestone 128", "crafting_table", "oak_log 10", "cooked_beef 8",
];
/** A chamber deep in the rock with a small lake of lava on one side, where the player stands. */
const CHAMBER = [
  "fill ~-1 -51 ~-4 ~5 -51 ~4 stone", "fill ~-1 -50 ~-1 ~1 -48 ~1 air", "fill ~6 -56 ~-4 ~13 -51 ~4 lava", "fill ~2 -50 ~-4 ~13 -47 ~4 air",
  `tp ${NAME} ~ -50 ~`,
];

/** Lets a player play on in a new world the console has prepared, and gives back whether `isDone` came true in time. */
async function playOn(minutes: number, prepare: (server: GameServer, bot: Bot) => Promise<void>, isDone: (server: GameServer, bot: Bot, notes: string[]) => Promise<boolean>): Promise<string[]> {
  const server = await startWorld(join(mkdtempSync(join(tmpdir(), "player-bot-")), "server"), { "level-seed": "778" });
  try {
    const bot = await joinWorld(server.port);
    await prepare(server, bot);
    const notes: string[] = [];
    const end = Date.now() + minutes * MINUTES;
    let isThere = false;
    const watch = setInterval(async () => { isThere ||= await isDone(server, bot, notes); }, 1000);
    await new Player(bot, new Memory(), (what, more) => notes.push(`${what} ${JSON.stringify(more ?? {})}`), () => isThere || Date.now() > end).play(async () => true);
    clearInterval(watch);
    assert.ok(isThere || await isDone(server, bot, notes), notes.join("\n"));
    bot.quit();
    return notes;
  } finally {
    await server.stop();
  }
}

const equip = async (server: GameServer) => {
  for (const item of READY) {
    await server.command(`give ${NAME} ${item}`);
  }
};
const prepare = async (server: GameServer) => {
  await equip(server);
  for (const command of CHAMBER) {
    await server.command(`execute at ${NAME} run ${command}`);
  }
};
const isTrue = async (server: GameServer, command: string) => /Test passed/.test(await server.command(command));

test("from lava and water to a portal, the Nether and back", async () => {
  await playOn(12, prepare, (server) =>
    isTrue(server, `execute in minecraft:overworld if entity @a[name=${NAME},distance=0..,advancements={minecraft:story/enter_the_nether=true}] if items entity ${NAME} container.* netherrack`));
});

/** So far down its own staircase the player dies. */
const DEPTH = 15;

test("after a death it goes back down for its things and puts its armour on again", async () => {
  let top: number | undefined;
  let hasDied = false;
  await playOn(8, equip, async (server, bot) => {
    const { y } = bot.entity.position;
    top ??= y;
    if (!hasDied && y < top - DEPTH) {
      hasDied = true;
      await server.command(`kill ${NAME}`);
      return false;
    }
    return hasDied && await isTrue(server, `execute if items entity ${NAME} container.* diamond_pickaxe if items entity ${NAME} armor.chest iron_chestplate`);
  });
});
