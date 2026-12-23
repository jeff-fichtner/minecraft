import assert from "node:assert/strict";
import { basename } from "node:path";
import { test } from "node:test";
import { GameData } from "../../src/game-data.ts";
import { countBlocks, readHolders } from "../../src/views/blocks.ts";
import { readPlayers } from "../../src/views/players.ts";
import { readScores, readStorages } from "../../src/views/progress.ts";
import { readSettings } from "../../src/views/settings.ts";
import { areaOf } from "../../src/world/area.ts";
import { compound, numbers, text } from "../../src/world/nbt.ts";
import { OVERWORLD, World } from "../../src/world/world.ts";
import { testWorlds } from "./worlds.ts";

test("every world can be looked at, those of older versions too", async (t) => {
  const data = GameData.load(process.env.MINECRAFT_GAME_DATA!);
  for (const folder of testWorlds()) {
    const world = await World.open(folder, data);
    const settings = await readSettings(world) as { seed: string; difficulty: string; rules: object; spawn: { pos: number[] } };
    assert.match(settings.seed, /^-?\d+$/, folder);
    assert.ok(settings.difficulty, folder);
    assert.ok(Object.keys(settings.rules).length > 40, folder);
    const players = await readPlayers(world) as { mostHealth: number; health: number }[];
    assert.ok(players.every(({ health, mostHealth }) => health >= 0 && health <= mostHealth), folder);
    let holders = 0;
    for (const dimension of await world.dimensions()) {
      holders += (await readHolders(world, dimension, undefined)).length;
    }
    const scores = await readScores(world, undefined, undefined);
    await readStorages(world);
    const [x, , z] = numbers(compound(world.settings.spawn).pos) as [number, number, number];
    const isMade = text((await world.lookAtChunk(OVERWORLD, "region", x >> 4, z >> 4))?.Status) === "minecraft:full";
    const area = areaOf({ x: (x >> 4) * 16, y: -64, z: (z >> 4) * 16 }, { x: (x >> 4) * 16 + 15, y: 319, z: (z >> 4) * 16 + 15 });
    const blocks = Object.entries(await countBlocks(world, OVERWORLD, area));
    assert.equal(blocks.reduce((sum, [, count]) => sum + count, 0), isMade ? 16 * 16 * 384 : 0, folder);
    assert.ok(blocks.every(([name]) => !name.includes("undefined")), folder);
    t.diagnostic(`${basename(folder)} (${world.version}): ${players.length} players, ${holders} holders, ${scores.length} objectives, ${blocks.length} kinds of block at the spawn`);
  }
});
