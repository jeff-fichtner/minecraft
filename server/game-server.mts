import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { constants, freemem, setPriority } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const GB = 1024 ** 3;
/** What stays free for everything else on this computer while a server runs. */
export const STAYS_FREE = 4 * GB;
const LONGEST_WAIT_MINUTES = 60;

/** What a server that only programs on this computer join needs to be told, whatever world it runs. */
const PROPERTIES = {
  "server-ip": "127.0.0.1",
  "level-name": "world",
  "online-mode": "false",
  "enforce-secure-profile": "false",
  "white-list": "false",
  "pause-when-empty-seconds": "-1",
};

export interface ServerOptions {
  /** The folder the server runs in, which must not be there yet unless `goesOn` is set. */
  folder: string;
  /** Whether to load the world a server left in the folder before, instead of a new one. */
  goesOn?: boolean;
  /** The server jar, in a folder with the eula.txt that says its licence was accepted. */
  jar: string;
  javaHome: string;
  /** Java's own options, the limit on its memory among them. */
  memory: string[];
  /** All the memory the server and what joins it take together, in bytes. */
  takes: number;
  properties: Record<string, string>;
  /** The world to run a copy of. Without one the server makes a new one. */
  world?: string | undefined;
  /** Changes the server's own copy of the world before it starts. */
  prepare?: ((copy: string) => void) | undefined;
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done, failed) => probe.once("error", failed).listen(0, "127.0.0.1", done));
  const { port } = probe.address() as { port: number };
  await new Promise((done) => probe.close(done));
  return port;
}

/** Other programs come and go on this computer, so a server waits for its memory. */
async function memoryIsFree(takes: number): Promise<void> {
  for (let left = LONGEST_WAIT_MINUTES * 60; freemem() < takes + STAYS_FREE; left -= 1) {
    if (left === 0) {
      throw new Error(`only ${(freemem() / GB).toFixed(1)} GB of memory is free after ${LONGEST_WAIT_MINUTES} minutes; the server is started only with ${((takes + STAYS_FREE) / GB).toFixed(1)} GB free`);
    }
    await wait(1000);
  }
}

const running = new Set<ChildProcess>();
let isGuarded = false;

/** No server outlives the program that started it, unless that program is ended by force. */
function guard(child: ChildProcess): void {
  running.add(child);
  child.once("exit", () => running.delete(child));
  if (!isGuarded) {
    isGuarded = true;
    process.once("exit", () => running.forEach((one) => one.kill()));
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.once(signal, () => process.exit(1));
    }
  }
}

/** A Minecraft server that only this computer can reach, with a world in a folder of its own. */
export class GameServer {
  readonly port: number;
  /** The server's own world. */
  readonly world: string;
  readonly #process: ChildProcess;
  #output = "";
  #marks = 0;

  private constructor(process: ChildProcess, port: number, world: string) {
    this.#process = process;
    this.port = port;
    this.world = world;
    process.stdout!.on("data", (data) => { this.#output += data; });
    // A server that ended by itself doesn't read what it is told last. That it ended shows in its exit code.
    process.stdin!.on("error", () => {});
    process.stderr!.on("data", (data) => { this.#output += data; });
  }

  static async start({ folder, jar, javaHome, memory, takes, properties, world, prepare, goesOn = false }: ServerOptions): Promise<GameServer> {
    const eula = join(dirname(jar), "eula.txt");
    if (!/^eula=true$/m.test(readFileSync(eula, "utf8"))) {
      throw new Error(`${eula} doesn't say the licence was accepted`);
    }
    await memoryIsFree(takes);
    if (!goesOn) {
      mkdirSync(folder, { recursive: false });
    }
    copyFileSync(eula, join(folder, "eula.txt"));
    const copy = join(folder, "world");
    if (world !== undefined) {
      cpSync(world, copy, { recursive: true });
      prepare?.(copy);
    }
    const port = await freePort();
    const settings = { ...PROPERTIES, ...properties, "server-port": String(port) };
    writeFileSync(join(folder, "server.properties"), Object.entries(settings).map(([name, value]) => `${name}=${value}\n`).join(""));
    const java = join(javaHome, "bin", "java");
    const child = spawn(java, [...memory, `-DbundlerRepoDir=${dirname(folder)}`, "-jar", jar, "nogui"], { cwd: folder });
    try {
      await once(child, "spawn");
    } catch (error) {
      throw new Error(`${java} didn't start: ${(error as Error).message}`);
    }
    guard(child);
    // Whoever is using this computer comes first.
    setPriority(child.pid!, constants.priority.PRIORITY_BELOW_NORMAL);
    const server = new GameServer(child, port, copy);
    try {
      await server.#until(/Done \(/, 180);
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
      if (this.#hasEnded) {
        break;
      }
      await wait(50);
    }
    throw new Error(`the server didn't say ${pattern}: ${this.#output.slice(-2000)}`);
  }

  get #hasEnded(): boolean {
    return this.#process.exitCode !== null || this.#process.signalCode !== null;
  }

  get output(): string {
    return this.#output;
  }

  get processId(): number {
    return this.#process.pid!;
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
    if (!this.#hasEnded) {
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
