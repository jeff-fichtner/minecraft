import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import type { Edit } from "../../src/copies.ts";
import { readScores } from "../../src/views/progress.ts";
import { areaOf } from "../../src/world/area.ts";
import { compound, numbers } from "../../src/world/nbt.ts";
import { OVERWORLD, World } from "../../src/world/world.ts";
import { testWorlds } from "../real/worlds.ts";
import { configFor, editCopy, gameData, makeFolder, visit, VISITOR } from "./proof.ts";

interface Board {
  objective: string;
  criteria: string;
}

/** Edits a copy of each of a share of the worlds of this version, and reads the values back in the game. */
export function editRealWorlds(share: number, shares: number): void {
  test(`copies of real worlds load with their edits (${share} of ${shares})`, async (t) => {
    const data = gameData();
    const worlds: World[] = [];
    for (const folder of testWorlds()) {
      const world = await World.open(folder, data);
      if (world.isCurrentLayout && world.dataVersion === data.dataVersion) {
        worlds.push(world);
      }
    }
    for (const world of worlds.filter((_, at) => at % shares === share - 1)) {
      await t.test(basename(world.folder), async (one) => {
        const { folder, remove } = makeFolder("real");
        one.after(remove);
        const owner = world.owner !== undefined && world.players.includes(world.owner) ? world.owner : undefined;
        const [x, y, z] = numbers(compound(world.settings.spawn).pos) as [number, number, number];
        const floor = areaOf({ x: x + 1, y: y + 20, z: z + 1 }, { x: x + 3, y: y + 20, z: z + 3 });
        const chest = { x: x + 1, y: y + 21, z: z + 1 };
        const hasPacks = existsSync(join(world.folder, "datapacks")) && readdirSync(join(world.folder, "datapacks")).length > 0;
        const board = (await readScores(world, undefined, undefined) as Board[]).find(({ criteria }) => criteria === "dummy")?.objective;
        const edits: Edit[] = [
          { edit: "rule", rule: "advance_time", value: false },
          { edit: "rule", rule: "natural_health_regeneration", value: false },
          { edit: "time", ticks: 37000 },
          { edit: "weather", weather: "rain", ticks: 100000 },
          { edit: "difficulty", difficulty: "hard" },
          { edit: "blocks", ...floor, block: "gold_block" },
          { edit: "blocks", from: chest, to: chest, block: "barrel[facing=up]" },
          { edit: "container_slot", ...chest, slot: 13, item: "emerald", count: 21 },
          ...board === undefined ? [] : [{ edit: "score", objective: board, holder: "#save-tools", value: 4242 } as const],
          ...owner === undefined ? [] : [
            { edit: "player_slot", slot: "inventory.20", item: "netherite_pickaxe", components: "{enchantments:{efficiency:5}}" } as const,
            { edit: "player_slot", slot: "enderchest.26", item: "cake" } as const,
            { edit: "player_xp", level: 33 } as const,
            { edit: "player_health", health: 13 } as const,
            { edit: "player_place", dimension: OVERWORLD, x: x + 2.5, y: y + 21, z: z + 2.5 } as const,
          ],
        ];
        const config = configFor(folder, dirname(world.folder));
        const edited = await editCopy(config, world.folder, "Edited", edits);
        await visit(folder, edited.copy, owner, async (say) => {
          const expect = async (command: string, said: RegExp) => assert.match(await say(command), said, command);
          await expect("time query time", /is at 37000 tick/);
          await expect("execute if predicate {type:\"minecraft:weather_check\",raining:true,thundering:false}", /Test passed/);
          await say(`forceload add ${floor.from.x} ${floor.from.z} ${floor.to.x} ${floor.to.z}`);
          await expect(`execute if block ${floor.from.x} ${floor.from.y} ${floor.from.z} gold_block`, /Test passed/);
          await expect(`execute if block ${floor.to.x} ${floor.to.y} ${floor.to.z} gold_block`, /Test passed/);
          await expect(`execute if items block ${chest.x} ${chest.y} ${chest.z} container.13 emerald[count=21]`, /Test passed/);
          if (board !== undefined) {
            await expect(`scoreboard players get #save-tools ${board}`, /has 4242 /);
          }
          if (owner !== undefined) {
            await expect(`execute if items entity ${VISITOR} inventory.20 netherite_pickaxe[enchantments={efficiency:5}]`, /Test passed/);
            await expect(`execute if items entity ${VISITOR} enderchest.26 cake`, /Test passed/);
            await expect(`data get entity ${VISITOR} XpLevel`, /: 33$/m);
            await expect(`data get entity ${VISITOR} Health`, /: 13\.0f$/m);
            // A world's own packs may move a player who joins, as One Block's does.
            if (!hasPacks) {
              await expect(`data get entity ${VISITOR} Pos`, new RegExp(`\\[${x + 2.5}d, ${y + 21}\\.0d, ${z + 2.5}d\\]`));
            }
          }
        });
        one.diagnostic(`${edits.length} edits, ${edited.chunksChanged} chunks changed`);
      });
    }
  });
}
