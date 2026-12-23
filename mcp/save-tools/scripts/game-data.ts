import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

/**
 * Asks a Minecraft server jar for its blocks, items and rules and writes them to a file. No server is started: the jar's own
 * classes are read by GameData.java.
 */
const [jar, target] = process.argv.slice(2);
if (jar === undefined || target === undefined || !existsSync(jar)) {
  throw new Error("Usage: npm run game-data -- <server jar> <file to write>");
}
if (process.env.JAVA_HOME === undefined) {
  throw new Error("JAVA_HOME is not set; it must point at the Java the server needs");
}
const java = join(process.env.JAVA_HOME, "bin", "java");

function run(args: string[], folder: string): void {
  const { status, stderr } = spawnSync(java, args, { cwd: folder, encoding: "utf8" });
  if (status !== 0) {
    throw new Error(`java ended with ${status}: ${stderr}`);
  }
}

const folder = mkdtempSync(join(tmpdir(), "game-data-"));
try {
  // With no main class named, the jar unpacks what it holds and ends.
  run(["-DbundlerMainClass=", "-jar", resolve(jar)], folder);
  const jars = ["versions", "libraries"].flatMap((part) => readdirSync(join(folder, part), { recursive: true, encoding: "utf8" }).map((file) => join(part, file)));
  const classPath = jars.filter((file) => file.endsWith(".jar")).join(delimiter);
  run(["-Xmx1G", "-cp", classPath, join(import.meta.dirname, "GameData.java"), resolve(target)], folder);
} finally {
  rmSync(folder, { recursive: true });
}
console.log(`Wrote ${resolve(target)}`);
