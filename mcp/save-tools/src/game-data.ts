import { readFileSync } from "node:fs";
import { Refusal } from "./refusal.ts";

interface BlockKind {
  properties?: Record<string, string[]>;
  defaults?: Record<string, string>;
  blockEntity?: string;
  container?: { slots: number };
}

interface Rule {
  type: "boolean" | "integer";
  default: boolean | number;
  least?: number;
  most?: number;
}

export interface BlockState {
  name: string;
  properties: Record<string, string>;
}

/** An id with its namespace: `stone` is `minecraft:stone`. */
export function fullId(id: string): string {
  return id.includes(":") ? id : `minecraft:${id}`;
}

/** What one version of the game knows: its blocks with their states, its items, its rules. */
export class GameData {
  readonly version!: string;
  readonly dataVersion!: number;
  readonly blocks!: Record<string, BlockKind>;
  /** The most of each item one slot holds. */
  readonly items!: Record<string, number>;
  readonly components!: string[];
  readonly rules!: Record<string, Rule>;
  readonly readOnlyCriteria!: string[];

  static load(file: string): GameData {
    return GameData.from(JSON.parse(readFileSync(file, "utf8")), file);
  }

  static from(values: Partial<GameData>, name: string): GameData {
    for (const key of ["version", "dataVersion", "blocks", "items", "components", "rules", "readOnlyCriteria"] as const) {
      if (values[key] === undefined) {
        throw new Error(`${name} has no ${key}; make it again with npm run game-data`);
      }
    }
    return Object.assign(new GameData(), values);
  }

  block(name: string): BlockKind {
    if (!Object.hasOwn(this.blocks, name)) {
      throw new Refusal(`Minecraft ${this.version} has no block ${name}`);
    }
    return this.blocks[name]!;
  }

  /** The properties a block has when nothing says otherwise; none for a block this version doesn't know. */
  defaultsOf(name: string): Record<string, string> {
    return (Object.hasOwn(this.blocks, name) ? this.blocks[name]!.defaults : undefined) ?? {};
  }

  mostInSlot(item: string): number {
    if (!Object.hasOwn(this.items, item)) {
      throw new Refusal(`Minecraft ${this.version} has no item ${item}`);
    }
    return this.items[item]!;
  }

  /** Reads a block as commands write it, `oak_stairs[facing=east]`. Properties left out have the block's default. */
  parseBlock(text: string): BlockState {
    const parts = /^([a-z0-9_.:/-]+)(?:\[([^\]]*)\])?$/.exec(text.trim());
    if (parts === null) {
      throw new Refusal(`${text} isn't a block; write it as oak_stairs[facing=east]`);
    }
    const name = fullId(parts[1]!);
    const kind = this.block(name);
    const properties = { ...kind.defaults };
    for (const pair of (parts[2] ?? "").split(",").filter((part) => part.trim() !== "")) {
      const [key, value] = pair.split("=").map((part) => part.trim());
      const values = kind.properties !== undefined && Object.hasOwn(kind.properties, key!) ? kind.properties[key!] : undefined;
      if (values === undefined) {
        throw new Refusal(`${name} has no property ${key}; it has ${Object.keys(kind.properties ?? {}).join(", ") || "none"}`);
      }
      if (value === undefined || !values.includes(value)) {
        throw new Refusal(`${key} of ${name} is one of ${values.join(", ")}, not ${value}`);
      }
      properties[key!] = value;
    }
    return { name, properties };
  }
}
