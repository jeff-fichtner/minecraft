import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { freemem } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const GB = 1024 ** 3;
const LEAST_FREE = 4 * GB;
/** Together with what Java needs beside its heap, this stays under 1.5 GB. */
const MEMORY = ["-Xmx900M", "-XX:MaxMetaspaceSize=220M", "-XX:ReservedCodeCacheSize=80M", "-XX:+UseSerialGC"];

export function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is not set`);
  }
  return value.trim();
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done, failed) => probe.once("error", failed).listen(0, "127.0.0.1", done));
  const { port } = probe.address() as { port: number };
  await new Promise((done) => probe.close(done));
  return port;
}

/** A Minecraft server that only this computer can reach, with a copy of a world in a folder of its own. */
export class GameServer {
  readonly port: number;
  /** The server's own copy of the world. */
  readonly world: string;
  readonly #process: ChildProcess;
  #output = "";
  #marks = 0;

  private constructor(process: ChildProcess, port: number, world: string) {
    this.#process = process;
    this.port = port;
    this.world = world;
    process.stdout!.on("data", (data) => { this.#output += data; });
    process.stderr!.on("data", (data) => { this.#output += data; });
  }

  /**
   * Starts the server in `folder`, which must not be there yet, on a copy of the world, or on a new flat world when there is
   * none. `prepare` may change the server's own copy first.
   */
  static async start(folder: string, world?: string, prepare?: (copy: string) => void): Promise<GameServer> {
    if (freemem() < LEAST_FREE) {
      throw new Error(`only ${(freemem() / GB).toFixed(1)} GB of memory is free; the server is started only with 4 GB free`);
    }
    const jar = setting("MINECRAFT_SERVER_JAR");
    const eula = join(dirname(jar), "eula.txt");
    if (!/^eula=true$/m.test(readFileSync(eula, "utf8"))) {
      throw new Error(`${eula} doesn't say the licence was accepted`);
    }
    mkdirSync(folder, { recursive: false });
    copyFileSync(eula, join(folder, "eula.txt"));
    const copy = join(folder, "world");
    if (world !== undefined) {
      cpSync(world, copy, { recursive: true });
      prepare?.(copy);
    }
    const port = await freePort();
    writeFileSync(join(folder, "server.properties"), [
      "server-ip=127.0.0.1", `server-port=${port}`, "level-name=world", "level-type=minecraft\\:flat", "level-seed=1", "online-mode=false", "enforce-secure-profile=false",
      "network-compression-threshold=-1", "view-distance=3", "simulation-distance=3", "spawn-protection=0", "white-list=false", "pause-when-empty-seconds=-1", "",
    ].join("\n"));
    const java = join(setting("JAVA_HOME"), "bin", "java");
    const child = spawn(java, [...MEMORY, `-DbundlerRepoDir=${dirname(folder)}`, "-jar", jar, "nogui"], { cwd: folder });
    const server = new GameServer(child, port, copy);
    try {
      await server.#until(/Done \(/, 120);
    } catch (error) {
      child.kill();
      throw error;
    }
    return server;
  }

  async #until(pattern: RegExp, seconds: number): Promise<void> {
    for (let left = seconds * 20; left > 0; left -= 1) {
      if (pattern.test(this.#output)) {
        return;
      }
      if (this.#process.exitCode !== null) {
        break;
      }
      await wait(50);
    }
    throw new Error(`the server didn't say ${pattern}: ${this.#output.slice(-2000)}`);
  }

  get output(): string {
    return this.#output;
  }

  /** Runs a command and gives back what the server said to it. */
  async command(command: string): Promise<string> {
    const from = this.#output.length;
    this.#marks += 1;
    const mark = `mark-${this.#marks}-end`;
    this.#process.stdin!.write(`${command}\nsay ${mark}\n`);
    await this.#until(new RegExp(mark), 60);
    const said = this.#output.slice(from).split(/\r?\n/).filter((line) => line !== "" && !line.includes(mark));
    return said.map((line) => line.replace(/^\[[^\]]*\] \[[^\]]*\]: /, "")).join("\n");
  }

  /** Saves the world and stops. */
  async stop(): Promise<void> {
    if (this.#process.exitCode === null) {
      const closed = new Promise((done) => this.#process.once("exit", done));
      this.#process.stdin!.write("stop\n");
      const timer = setTimeout(() => this.#process.kill(), 60_000);
      await closed;
      clearTimeout(timer);
    }
  }

  kill(): void {
    this.#process.kill();
  }
}
