import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig } from "./config.ts";
import { editWorld, listWorlds, openWorld } from "./copies.ts";
import { fullId, GameData } from "./game-data.ts";
import { Refusal } from "./refusal.ts";
import { readArea, readHolders } from "./views/blocks.ts";
import { readPlayers } from "./views/players.ts";
import { readScores, readStorages } from "./views/progress.ts";
import { readSettings } from "./views/settings.ts";
import { areaOf } from "./world/area.ts";
import { refuseIfOpen } from "./world/lock.ts";
import { OVERWORLD, type World } from "./world/world.ts";

const config = loadConfig();
const gameData = GameData.load(config.gameData);
const server = new McpServer({ name: "minecraft-save-tools", version: "0.1.0" });

const answer = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 1) }] });

/** Reads from a world, and gives nothing back when the game opened it meanwhile: some of it may be from before and some after. */
async function look(folder: string, read: (world: World) => Promise<unknown>) {
  const opened = await openWorld(config, gameData, folder);
  const found = await read(opened);
  refuseIfOpen(opened.folder);
  return answer(found);
}

const world = z.string().describe("A world's folder, from list_worlds");
const dimension = z.string().optional().describe("Such as the_nether; the overworld when left out");
const position = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });
const player = z.string().optional().describe("The player's id from players; the world's owner when left out");

server.registerTool("list_worlds", {
  description: "Lists the worlds that can be read, copies among them, with when each was last changed and whether the game has it open. An open world isn't read.",
}, async () => answer(listWorlds(config)));

server.registerTool("overview", {
  description: "A world's version, seed, spawn, difficulty, clocks, weather, rules, data packs, dimensions and players.",
  inputSchema: { world },
}, async (args) => await look(args.world, readSettings));

server.registerTool("players", {
  description: "Every player of a world with place, health, food, XP, what is in each slot, and the ender chest. Slots have the names the game's item command uses.",
  inputSchema: { world },
}, async (args) => await look(args.world, readPlayers));

server.registerTool("containers", {
  description: "What holds items: chests, furnaces and the like, and entities such as chest minecarts, with what is in each slot. A loot chest nobody has opened shows its loot table instead. Each half of a double chest is listed by itself. Without corners the whole dimension is read.",
  inputSchema: {
    world,
    dimension,
    from: position.optional().describe("One corner of an area"),
    to: position.optional().describe("The opposite corner"),
    kind: z.string().optional().describe("Only holders whose kind contains this, such as barrel"),
    holding: z.string().optional().describe("Only holders of an item whose name contains this"),
    empty: z.boolean().optional().describe("Also holders with nothing in them"),
    limit: z.number().int().min(1).optional().describe("How many to list at most (200 when left out)"),
  },
}, async (args) => {
  if ((args.from === undefined) !== (args.to === undefined)) {
    throw new Refusal("an area has two corners: give both from and to, or neither");
  }
  const area = args.from === undefined || args.to === undefined ? undefined : areaOf(args.from, args.to);
  return await look(args.world, async (opened) => {
    const holders = (await readHolders(opened, fullId(args.dimension ?? OVERWORLD), area)).filter((holder) => {
      const held = Object.values(holder.slots);
      return (args.kind === undefined || holder.kind.includes(args.kind))
        && (args.holding === undefined || JSON.stringify(held).includes(args.holding))
        && (args.empty === true || held.length > 0 || holder.unopened !== undefined);
    });
    return { found: holders.length, holders: holders.slice(0, args.limit ?? 200) };
  });
});

server.registerTool("area", {
  description: "The blocks in a box, counted by kind and state, and all that its block entities keep. With block, also where the blocks stand whose name or state contains it.",
  inputSchema: {
    world,
    dimension,
    from: position,
    to: position,
    block: z.string().optional().describe("Such as diamond_ore, or facing=east"),
    limit: z.number().int().min(1).optional().describe("How many places and block entities to list at most (200 when left out)"),
  },
}, async (args) => await look(args.world, (opened) =>
  readArea(opened, fullId(args.dimension ?? OVERWORLD), areaOf(args.from, args.to), args.block, args.limit ?? 200)));

server.registerTool("scoreboards", {
  description: "The scoreboard's objectives, each with its criteria and the score of every holder.",
  inputSchema: { world, objective: z.string().optional().describe("Only this objective"), holder: z.string().optional().describe("Only this holder's scores") },
}, async (args) => await look(args.world, (opened) => readScores(opened, args.objective, args.holder)));

server.registerTool("storages", {
  description: "The command storages, which data packs keep their own values in, as commands write them.",
  inputSchema: { world },
}, async (args) => await look(args.world, readStorages));

const item = {
  item: z.string().nullable().optional().describe("Such as diamond_sword, or null to empty the slot; left out, the item there stays"),
  count: z.number().optional().describe("1 when a new item is given without it"),
  components: z.string().nullable().optional().describe("As commands write them, such as {enchantments:{sharpness:5}}, or null for none. Only their names are checked: the game drops an item whose components it can't read."),
};

const edit = z.discriminatedUnion("edit", [
  z.object({ edit: z.literal("rule"), rule: z.string(), value: z.union([z.boolean(), z.number()]) }).describe("Sets a game rule, by its name in overview"),
  z.object({ edit: z.literal("time"), ticks: z.number().describe("In all since the first day: a day has 24000, and 1000 is its morning"), clock: z.string().optional().describe("A clock's name in overview; the overworld's when left out") })
    .describe("Sets a clock. How long the world has been played stays."),
  z.object({ edit: z.literal("weather"), weather: z.enum(["clear", "rain", "thunder"]), ticks: z.number().describe("How long it lasts") }),
  z.object({ edit: z.literal("difficulty"), difficulty: z.enum(["peaceful", "easy", "normal", "hard"]) }),
  z.object({ edit: z.literal("player_slot"), player, slot: z.string().describe("hotbar.0 to 8, inventory.0 to 26, enderchest.0 to 26, armor.head, armor.chest, armor.legs, armor.feet or weapon.offhand"), ...item })
    .describe("Sets what a slot of a player holds"),
  z.object({ edit: z.literal("player_xp"), player, level: z.number().optional(), progress: z.number().optional().describe("Towards the next level, from 0 up to but not 1") }),
  z.object({ edit: z.literal("player_health"), player, health: z.number().describe("In half hearts") }),
  z.object({ edit: z.literal("player_place"), player, x: z.number(), y: z.number(), z: z.number(), dimension: z.string().optional().describe("Theirs when left out"), yaw: z.number().optional(), pitch: z.number().optional() })
    .describe("Moves a player. What is at the place isn't looked at; area shows it."),
  z.object({ edit: z.literal("container_slot"), dimension, ...position.shape, slot: z.number(), ...item }).describe("Sets what a slot of a chest, furnace, hopper or the like holds"),
  z.object({ edit: z.literal("score"), objective: z.string(), holder: z.string(), value: z.number().nullable().describe("null takes the score away") }),
  z.object({ edit: z.literal("storage"), storage: z.string().describe("Such as skyblock:progress"), path: z.string().describe("Such as quests[0].done"), value: z.string().nullable().describe("As commands write it, such as 1b or \"text\"; null takes it away") })
    .describe("Sets one value in a command storage that is there"),
  z.object({ edit: z.literal("blocks"), dimension, from: position, to: position, block: z.string().describe("Such as oak_stairs[facing=east]; properties left out have the block's default") })
    .describe("Fills a box with one block, as the fill command does with strict: neighbours don't notice, so fences don't join, water doesn't flow and sand doesn't fall until something next to them changes. The game works out light and heights again when it loads the world."),
]);

server.registerTool("edit_world", {
  description: "Makes the edits, in order, in a copy of a world, as a new world in the folder for copies. The world itself is only read, and no world is written over. The copy is read back: it stays only when nothing differs outside the edits. The answer lists old and new values. When one edit can't be made there is no copy, and the answer says why.",
  inputSchema: { world, name: z.string().describe("The new world's name, for its folder and for the game's list of worlds"), edits: z.array(edit).min(1) },
}, async (args) => answer(await editWorld(config, gameData, args.world, args.name, args.edits)));

await server.connect(new StdioServerTransport());
