import type { Vec3 } from "vec3";
import type { Ways } from "./ways.ts";

/** A block the player saw, and where it stood then. */
export interface Seen {
  at: Vec3;
  from: Vec3;
}

/** The edge of the lava: where the player stands above it, and which way the lava is. */
export interface Rim {
  stand: Vec3;
  ahead: Vec3;
  /** Whether the lava lies two blocks below the player instead of one. */
  isDeep: boolean;
}

/**
 * Where obsidian is made: a niche in the wall of a tunnel with a hole in its floor. Lava goes into the hole, where it can't
 * flow, and water over it.
 */
export interface Mould {
  stand: Vec3;
  side: Vec3;
}

/** A frame around two blocks side by side, three high, which start with `inside`. The player stands before it. */
export interface Frame {
  stand: Vec3;
  inside: Vec3;
  along: Vec3;
}

/** Where it died with things worth going back for, and how often it has set out for them. */
export interface Lost {
  at: Vec3;
  dimension: string;
  tries: number;
}

/** What the player remembers of its world. It outlasts leaving the world and loading it again. */
export class Memory {
  /** The ways it has gone in each dimension. */
  readonly ways = new Map<string, Ways>();
  /** Where it came into the world. */
  home: Vec3 | undefined;
  /** What it has got to so far. */
  readonly reached = new Set<string>();
  /** Water, lava, drops and whatever else a tunnel had to end at. */
  readonly blocked: Vec3[] = [];
  water: Seen[] = [];
  lava: Seen[] = [];
  /** Where there is no lava left that can be got at. */
  readonly emptied: Vec3[] = [];
  rim: Rim | undefined;
  mould: Mould | undefined;
  frame: Frame | undefined;
  /** Whether the frame is a portal by now. */
  isLit = false;
  /** Whether it has looked for food for the way in this life. */
  hasProvided = false;
  /** Whether it died in the night that isn't over yet. */
  hasDiedTonight = false;
  /** The portal block the player came out of in the Nether. */
  gate: Vec3 | undefined;
  /** Where its things lie after a death, and how often it tried to get there. */
  lost: Lost | undefined;
}
