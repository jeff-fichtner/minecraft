import { createHash } from "node:crypto";
import { connect, type Socket } from "node:net";
import { setTimeout as wait } from "node:timers/promises";

/** The packets of Minecraft 26.3 this needs, by the numbers the game's own report gives them. */
const PROTOCOL = 777;
const LOGIN = { to: { hello: 0, acknowledged: 3 }, from: { disconnect: 0, finished: 2 } };
const CONFIGURATION = { to: { finished: 3, keepAlive: 4, knownPacks: 7 }, from: { disconnect: 2, finish: 3, keepAlive: 4, knownPacks: 15 } };
const PLAY = { to: { teleported: 0, keepAlive: 28 }, from: { disconnect: 32, keepAlive: 45, position: 73 } };

function varint(value: number): Buffer {
  const bytes: number[] = [];
  let left = value >>> 0;
  do {
    const more = left > 0x7f;
    bytes.push((left & 0x7f) | (more ? 0x80 : 0));
    left >>>= 7;
  } while (left > 0);
  return Buffer.from(bytes);
}

function readVarint(buffer: Buffer, at: number): { value: number; end: number } | undefined {
  let value = 0;
  for (let shift = 0, index = at; index < buffer.length; shift += 7, index += 1) {
    value |= (buffer[index]! & 0x7f) << shift;
    if ((buffer[index]! & 0x80) === 0) {
      return { value, end: index + 1 };
    }
  }
  return undefined;
}

const textOf = (value: string) => Buffer.concat([varint(Buffer.byteLength(value)), Buffer.from(value)]);

/** The id a server that checks no accounts gives a name. */
export function visitorId(name: string): string {
  const hash = createHash("md5").update(`OfflinePlayer:${name}`).digest();
  hash[6] = (hash[6]! & 0x0f) | 0x30;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  return hash.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/**
 * Joins a test server as a player who stands still, so that commands can read a player's values. It is no game: it answers only
 * what the server insists on.
 */
export class Visitor {
  readonly #socket: Socket;
  #waiting = Buffer.alloc(0);
  #phase: "login" | "configuration" | "play" = "login";
  #isPlaced = false;
  #ended: string | undefined;

  private constructor(socket: Socket) {
    this.#socket = socket;
    socket.on("data", (data) => this.#take(data));
    socket.on("close", () => { this.#ended ??= "the server closed the connection"; });
    socket.on("error", (error) => { this.#ended ??= error.message; });
  }

  static async join(port: number, name: string): Promise<Visitor> {
    const socket = connect(port, "127.0.0.1");
    const visitor = new Visitor(socket);
    const portBytes = Buffer.alloc(2);
    portBytes.writeUInt16BE(port);
    visitor.#send(0, varint(PROTOCOL), textOf("127.0.0.1"), portBytes, varint(2));
    visitor.#send(LOGIN.to.hello, textOf(name), Buffer.alloc(16));
    for (let left = 400; left > 0 && !visitor.#isPlaced; left -= 1) {
      if (visitor.#ended !== undefined) {
        throw new Error(`the visitor couldn't join: ${visitor.#ended}`);
      }
      await wait(50);
    }
    if (!visitor.#isPlaced) {
      throw new Error(`the visitor was still in ${visitor.#phase} after 20 seconds`);
    }
    return visitor;
  }

  leave(): void {
    this.#socket.end();
  }

  #send(id: number, ...parts: Buffer[]): void {
    const packet = Buffer.concat([varint(id), ...parts]);
    this.#socket.write(Buffer.concat([varint(packet.length), packet]));
  }

  #take(data: Buffer | string): void {
    this.#waiting = Buffer.concat([this.#waiting, Buffer.from(data as Buffer)]);
    for (;;) {
      const length = readVarint(this.#waiting, 0);
      if (length === undefined || this.#waiting.length < length.end + length.value) {
        return;
      }
      const packet = this.#waiting.subarray(length.end, length.end + length.value);
      this.#waiting = this.#waiting.subarray(length.end + length.value);
      const id = readVarint(packet, 0)!;
      this.#answer(id.value, packet.subarray(id.end));
    }
  }

  #answer(id: number, body: Buffer): void {
    if (this.#phase === "login") {
      if (id === LOGIN.from.finished) {
        this.#send(LOGIN.to.acknowledged);
        this.#phase = "configuration";
      } else if (id === LOGIN.from.disconnect) {
        this.#ended = body.toString();
      }
    } else if (this.#phase === "configuration") {
      if (id === CONFIGURATION.from.knownPacks) {
        this.#send(CONFIGURATION.to.knownPacks, body);
      } else if (id === CONFIGURATION.from.keepAlive) {
        this.#send(CONFIGURATION.to.keepAlive, body);
      } else if (id === CONFIGURATION.from.finish) {
        this.#send(CONFIGURATION.to.finished);
        this.#phase = "play";
      } else if (id === CONFIGURATION.from.disconnect) {
        this.#ended = body.toString();
      }
    } else if (id === PLAY.from.keepAlive) {
      this.#send(PLAY.to.keepAlive, body);
    } else if (id === PLAY.from.position) {
      // The number of the move, three doubles of place, three of speed, two floats of turning. All but the speed goes back.
      const place = readVarint(body, 0)!.end;
      this.#send(PLAY.to.teleported, body.subarray(0, place + 24), body.subarray(place + 48, place + 56));
      this.#isPlaced = true;
    } else if (id === PLAY.from.disconnect) {
      this.#ended = body.toString();
    }
  }
}
