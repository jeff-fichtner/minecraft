import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { loadConfig } from "../src/config.ts";
import { madeUpWorld } from "./made-up.ts";

const NAMES = ["MINECRAFT_WORLDS", "MINECRAFT_WORLD_COPIES", "MINECRAFT_GAME_DATA"];

async function settings(t: TestContext): Promise<{ folder: string; set(name: string, value: string | undefined): void }> {
  const { config } = await madeUpWorld(t);
  const before = NAMES.map((name) => process.env[name]);
  const set = (name: string, value: string | undefined) => {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  };
  t.after(() => NAMES.forEach((name, at) => set(name, before[at])));
  set("MINECRAFT_WORLDS", config.worlds[0]);
  set("MINECRAFT_WORLD_COPIES", config.copies);
  set("MINECRAFT_GAME_DATA", config.gameData);
  return { folder: join(config.copies, ".."), set };
}

test("every setting is required", async (t) => {
  const { set } = await settings(t);
  assert.equal(loadConfig().worlds.length, 1);
  for (const name of NAMES) {
    const value = process.env[name];
    set(name, undefined);
    assert.throws(loadConfig, new RegExp(`${name} is not set`));
    set(name, " ");
    assert.throws(loadConfig, new RegExp(`${name} is not set`));
    set(name, join(value!, "nowhere"));
    assert.throws(loadConfig, new RegExp(`${name} is not a`));
    set(name, value);
  }
});

test("copies don't go where worlds or the game are", async (t) => {
  const { folder, set } = await settings(t);
  set("MINECRAFT_WORLD_COPIES", join(folder, "saves"));
  assert.throws(loadConfig, /in a folder worlds are read from/);
  set("MINECRAFT_WORLD_COPIES", join(folder, "saves", "Made up", "data"));
  assert.throws(loadConfig, /in a folder worlds are read from/);
  symlinkSync(join(folder, "saves"), join(folder, "link"), "junction");
  set("MINECRAFT_WORLD_COPIES", join(folder, "link"));
  assert.throws(loadConfig, /in a folder worlds are read from/);
  for (const file of ["options.txt", "instance.cfg", "server.properties"]) {
    const inside = join(folder, file.slice(0, 3), "saves");
    mkdirSync(inside, { recursive: true });
    writeFileSync(join(inside, "..", file), "");
    set("MINECRAFT_WORLD_COPIES", inside);
    assert.throws(loadConfig, /in a game's own folder or in a world/);
  }
});
