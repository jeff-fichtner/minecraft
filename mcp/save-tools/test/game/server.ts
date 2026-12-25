import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { GameServer } from "../../../../server/game-server.mts";

/** Together with what Java needs beside its heap, this stays under TAKES. */
const MEMORY = ["-Xmx450M", "-XX:MaxMetaspaceSize=160M", "-XX:ReservedCodeCacheSize=80M", "-XX:+UseSerialGC"];

const TAKES = 800 * 1024 ** 2;

const PROPERTIES = {
  "level-type": "minecraft\\:flat",
  "level-seed": "1",
  "network-compression-threshold": "-1",
  "view-distance": "3",
  "simulation-distance": "3",
  "spawn-protection": "0",
};

export function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is not set`);
  }
  return value.trim();
}

/** Starts a server in `folder` on a copy of the world, or on a new flat world when there is none. */
export function startServer(folder: string, world?: string, prepare?: (copy: string) => void): Promise<GameServer> {
  return GameServer.start({
    folder, world, prepare, jar: setting("MINECRAFT_SERVER_JAR"), javaHome: setting("JAVA_HOME"), memory: MEMORY, takes: TAKES, properties: PROPERTIES,
  });
}

/** What the game's own list of worlds shows of one. `folder` is where a server ran, which leaves the game's classes there. */
export function worldListShows(folder: string, world: string): string {
  const jars = ["versions", "libraries"].flatMap((part) => readdirSync(join(folder, part), { recursive: true, encoding: "utf8" }).map((file) => join(folder, part, file)));
  const classPath = jars.filter((file) => file.endsWith(".jar")).join(delimiter);
  const java = join(setting("JAVA_HOME"), "bin", "java");
  const { stdout, stderr } = spawnSync(java, ["-Xmx500M", "-cp", classPath, join(import.meta.dirname, "WorldList.java"), world], { cwd: folder, encoding: "utf8" });
  const shown = /^.*LIST (.*)$/m.exec(stdout)?.[1]?.trim();
  if (shown === undefined) {
    throw new Error(`the list of worlds showed nothing: ${stdout}${stderr}`);
  }
  return shown;
}
