import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { madeUpWorld } from "./made-up.ts";

const SERVER = join(import.meta.dirname, "../src/server.ts");

test("the server lists, reads and edits worlds, and says why it refuses", async (t) => {
  const { config, world } = await madeUpWorld(t);
  const env = { MINECRAFT_WORLDS: config.worlds.join(";"), MINECRAFT_WORLD_COPIES: config.copies, MINECRAFT_GAME_DATA: config.gameData };
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env }));
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const answer = await client.callTool({ name, arguments: args });
    return { isError: answer.isError === true, text: (answer.content as { text: string }[])[0]!.text };
  };
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name), ["list_worlds", "overview", "players", "containers", "area", "scoreboards", "storages", "edit_world"]);
  assert.equal(JSON.parse((await call("list_worlds")).text)[0].world, world);
  assert.equal(JSON.parse((await call("overview", { world })).text).difficulty, "easy");
  assert.equal(JSON.parse((await call("players", { world })).text).length, 1);
  assert.equal(JSON.parse((await call("containers", { world, holding: "stick" })).text).found, 3);
  assert.match((await call("containers", { world, from: { x: 0, y: 0, z: 0 } })).text, /both from and to/);
  const corner = { x: 1, y: 16, z: 0 };
  assert.equal(JSON.parse((await call("area", { world, from: corner, to: corner, block: "chest" })).text).found.length, 1);
  assert.equal(JSON.parse((await call("scoreboards", { world })).text).length, 2);
  assert.ok(JSON.parse((await call("storages", { world })).text)["pack:progress"]);
  const edited = await call("edit_world", { world, name: "Night", edits: [{ edit: "time", ticks: 13000 }] });
  assert.equal(JSON.parse(edited.text).changes[0].to, 13000);
  assert.equal(JSON.parse((await call("overview", { world: join(config.copies, "Night") })).text).clocks["minecraft:overworld"].ticks, 13000);
  const refused = await call("edit_world", { world, name: "Night", edits: [{ edit: "time", ticks: 5 }] });
  assert.ok(refused.isError);
  assert.match(refused.text, /there already is a Night/);
});
