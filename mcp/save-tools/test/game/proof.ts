import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { editWorld, openWorld, type Edit, type EditedWorld } from "../../src/copies.ts";
import type { Config } from "../../src/config.ts";
import { GameData } from "../../src/game-data.ts";
import type { GameServer } from "../../../../server/game-server.mts";
import { setting, startServer } from "./server.ts";
import { Visitor, visitorId } from "./visitor.ts";

const OUT = join(import.meta.dirname, "../../out/server");
export const VISITOR = "Visitor";

/** What the game says when it can't read something it loads. */
const COMPLAINTS = /Recoverable errors|Couldn't (load|parse|read)|Failed to (load|read|parse|decode)|Unable to|Tried to load invalid|wrong location|Skipping (Entity|BlockEntity|block entity)|corrupt/i;
/** A plain server doesn't know the rules and registries of the mods some worlds were played with. */
const MODS = /Unknown registry key in ResourceKey\[[^\]]*\]: (?!minecraft:)/;

/** A folder for one test, taken away at its end. */
export function makeFolder(name: string): { folder: string; remove(): void } {
  mkdirSync(OUT, { recursive: true });
  const folder = mkdtempSync(join(OUT, `${name}-`));
  return { folder, remove: () => rmSync(folder, { recursive: true, maxRetries: 10, retryDelay: 200 }) };
}

export const gameData = () => GameData.load(setting("MINECRAFT_GAME_DATA"));

export function configFor(folder: string, worlds: string): Config {
  const copies = join(folder, "copies");
  mkdirSync(copies, { recursive: true });
  return { worlds: [worlds], copies, gameData: setting("MINECRAFT_GAME_DATA") };
}

export async function editCopy(config: Config, world: string, name: string, edits: Edit[]): Promise<EditedWorld> {
  const edited = await editWorld(config, gameData(), world, name, edits);
  // A copy can be opened again by the same tools.
  await openWorld(config, gameData(), edited.copy);
  return edited;
}

/** A server on a copy of a world, with a visitor in it who is the player `owner` was. */
export async function visit(folder: string, world: string | undefined, owner: string | undefined, ask: (say: (command: string) => Promise<string>, server: GameServer) => Promise<void>): Promise<GameServer> {
  const server = await startServer(join(folder, `run-${Math.random().toString(36).slice(2)}`), world, (copy) => {
    if (owner !== undefined && owner !== visitorId(VISITOR)) {
      copyFileSync(join(copy, "players/data", `${owner}.dat`), join(copy, "players/data", `${visitorId(VISITOR)}.dat`));
    }
  });
  try {
    const visitor = await Visitor.join(server.port, VISITOR);
    await ask((command) => server.command(command), server);
    visitor.leave();
  } finally {
    await server.stop();
  }
  const complaints = server.output.split(/\r?\n/).filter((line) => COMPLAINTS.test(line) && !MODS.test(line));
  assert.deepEqual(complaints, [], "the game complained about what it loaded");
  return server;
}
