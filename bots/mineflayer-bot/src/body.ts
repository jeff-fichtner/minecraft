import type { Bot } from "mineflayer";
import pathfinding from "mineflayer-pathfinder";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import type { goals } from "mineflayer-pathfinder";
import { setTimeout as wait } from "node:timers/promises";
import { Vec3 } from "vec3";
import { STONES } from "./needs.ts";
import { eyes, neighbours, seesEntity } from "./sight.ts";

const { Movements, pathfinder, goals: goalKinds } = pathfinding;

/** A step of the plan failed. What to do next is decided again from what the player carries. */
export class Setback extends Error {}
/** Water or lava came out behind a block. The hole is closed again. */
export class Flooded extends Setback {}

/** How far a player reaches, from the eyes to the middle of a block. */
export const REACH = 4.4;
const TICK = 50;
const HALF_WIDTH = 0.31;
/** How close to the middle of a block the player stands to have room on all sides. */
const CENTRED = 0.12;
/** How far a player falls below the next step without being hurt. */
const SAFE_DROP = 2;
/** Milliseconds until the next blow is worth its full strength. */
const SWORD_REST = 640;
const PICKAXE_REST = 850;
const HAND_REST = 500;
/** From here on a player heals by itself. */
const FULL_ENOUGH = 18;
export const MEATS = ["beef", "porkchop", "mutton"];
/** Worth eating as found, the best first. */
const FOODS = [...MEATS, "bread", "baked_potato", "apple", "carrot", "rabbit", "sweet_berries", "melon_slice"];
/** Mobs the game counts as hostile that leave a player alone who doesn't start it. */
const PEACEFUL_HOSTILES = ["enderman", "zombified_piglin"];
/** What is cheap to leave behind in a hole. */
const FILLERS = [...STONES, "dirt", "andesite", "diorite", "granite", "tuff", "cobbled_deepslate"];
/** The one to use up first comes first. */
const PICKAXES = ["wooden_pickaxe", "stone_pickaxe"];
const FLUIDS = ["water", "lava"];

export type Note = (what: string, more?: Record<string, unknown>) => void;

/** What the player's hands and feet do: walking, digging, placing, picking up and fighting, each with a time limit. */
export class Body {
  readonly bot: Bot;
  readonly note: Note;
  #isDead = false;
  /** Where the tunnel dug last came from, the newest place last. */
  #trail: Vec3[] = [];

  constructor(bot: Bot, note: Note) {
    this.bot = bot;
    this.note = note;
    bot.loadPlugin(pathfinder);
    const moves = new Movements(bot);
    // The path planner also knows the blocks inside the rock, so it may dig through nothing but leaves.
    for (const block of bot.registry.blocksArray) {
      if (!block.name.endsWith("_leaves")) {
        moves.blocksCantBreak.add(block.id);
      }
    }
    moves.allowParkour = false;
    moves.maxDropDown = 3;
    bot.pathfinder.setMovements(moves);
    bot.pathfinder.thinkTimeout = 4000;
    bot.on("death", () => {
      this.#isDead = true;
      this.#trail = [];
    });
    bot.on("spawn", () => { this.#isDead = false; });
  }

  readonly carried = (name: string): number =>
    this.bot.inventory.items().filter((item) => item.name === name).reduce((sum, item) => sum + item.count, 0);

  /** The block the player stands in: at an edge, the one whose floor carries the player. */
  feet(): Vec3 {
    const { x, y, z } = this.bot.entity.position;
    const middle = new Vec3(Math.floor(x), Math.floor(y + 0.2), Math.floor(z));
    if (!this.bot.entity.onGround || this.isSolid(middle.offset(0, -1, 0))) {
      return middle;
    }
    const near = [-HALF_WIDTH, HALF_WIDTH].flatMap((dx) => [-HALF_WIDTH, HALF_WIDTH].flatMap((dz) => [[dx, 0], [0, dz], [dx, dz]] as const));
    const carrying = near.map(([dx, dz]) => new Vec3(Math.floor(x + dx), middle.y, Math.floor(z + dz)));
    return carrying.find((at) => this.isSolid(at.offset(0, -1, 0))) ?? middle;
  }

  block(at: Vec3): Block {
    const block = this.bot.blockAt(at);
    if (block === null) {
      throw new Setback(`the world at ${at} isn't loaded`);
    }
    return block;
  }

  isSolid(at: Vec3): boolean {
    return this.block(at).boundingBox === "block";
  }

  isFluid(at: Vec3): boolean {
    const block = this.block(at);
    return FLUIDS.includes(block.name) || block.getProperties().waterlogged === true;
  }

  canReach(at: Vec3): boolean {
    return eyes(this.bot).distanceTo(at.offset(0.5, 0.5, 0.5)) <= REACH;
  }

  /** Before each thing the player does: whoever attacks comes first. */
  async lookOut(): Promise<void> {
    if (this.#isDead) {
      await this.#comeBack();
      throw new Setback("died");
    }
    await this.#fight();
    const isWet = () => this.isFluid(this.feet()) || this.isFluid(this.feet().offset(0, 1, 0));
    if (this.#trail.length > 0 && isWet()) {
      this.note("gets out of the water");
      while (this.#trail.length > 0 && isWet()) {
        await this.goBack(1);
      }
      throw new Flooded("the tunnel is flooded");
    }
  }

  /** Goes back up the tunnel it dug, so many steps. */
  async goBack(steps: number): Promise<void> {
    for (let left = steps; left > 0; left -= 1) {
      const last = this.#trail.pop();
      if (last === undefined) {
        return;
      }
      await this.stepTo(last, last.y > this.feet().y);
    }
  }

  async #comeBack(): Promise<void> {
    for (let left = 200; this.#isDead && left > 0; left -= 1) {
      await wait(TICK);
    }
    await wait(1000);
  }

  #attacker(): Entity | null {
    const { bot } = this;
    return bot.nearestEntity((entity) => entity.type === "hostile" && !PEACEFUL_HOSTILES.includes(entity.name ?? "")
      && entity.position.distanceTo(bot.entity.position) < 6 && seesEntity(bot, entity));
  }

  async #fight(): Promise<void> {
    if (this.#attacker() === null) {
      return;
    }
    const first = this.#attacker()?.name;
    this.note("fight", { mob: first, health: this.bot.health });
    await this.strike(() => this.#attacker(), 30);
    this.note("fight over", { mob: first, health: this.bot.health });
  }

  /** Hits whatever `find` gives until there is nothing left, at arm's length: it steps back from what comes close. */
  async strike(find: () => Entity | null, seconds: number): Promise<void> {
    const { bot } = this;
    const weapon = ["stone_sword", ...PICKAXES.toReversed()].find((name) => this.carried(name) > 0);
    if (weapon !== undefined) {
      await this.hold(weapon);
    }
    const rest = weapon === undefined ? HAND_REST : weapon === "stone_sword" ? SWORD_REST : PICKAXE_REST;
    let hit = 0;
    try {
      for (const end = Date.now() + seconds * 1000; Date.now() < end && !this.#isDead;) {
        const mob = find();
        if (mob === null) {
          return;
        }
        await bot.lookAt(mob.position.offset(0, mob.height * 0.7, 0), true);
        const distance = mob.position.distanceTo(bot.entity.position);
        if (distance < 3 && Date.now() - hit >= rest) {
          bot.attack(mob);
          hit = Date.now();
        }
        const isResting = Date.now() - hit < rest - 150;
        const isBackFree = this.#hasRoomBehind(mob);
        bot.setControlState("back", mob.type === "hostile" && isBackFree && (distance < 2.2 || (isResting && distance < 3)));
        bot.setControlState("forward", !isResting && distance >= 2.8 && mob.name !== "creeper");
        bot.setControlState("jump", (bot.entity as { isCollidedHorizontally?: boolean }).isCollidedHorizontally === true && distance >= 2.8);
        await wait(TICK);
      }
    } finally {
      bot.clearControlStates();
    }
  }

  /** Whether the player can step back from a mob without falling or bumping into something. */
  #hasRoomBehind(mob: Entity): boolean {
    const away = this.bot.entity.position.minus(mob.position);
    const length = Math.hypot(away.x, away.z) || 1;
    const behind = this.bot.entity.position.offset(away.x / length * 0.9, 0.2, away.z / length * 0.9).floored();
    return !this.isSolid(behind) && !this.isSolid(behind.offset(0, 1, 0)) && !this.isFluid(behind) && this.isSolid(behind.offset(0, -1, 0));
  }

  /** Eats what it carries until it is full enough to heal. */
  async eat(): Promise<void> {
    while (this.bot.food < FULL_ENOUGH) {
      const food = FOODS.find((name) => this.carried(name) > 0);
      if (food === undefined) {
        return;
      }
      await this.hold(food);
      try {
        await this.bot.consume();
      } catch (error) {
        throw new Setback(`eating ${food}: ${(error as Error).message}`);
      }
      this.note("ate", { food, now: this.bot.food });
    }
  }

  async hold(name: string): Promise<void> {
    const item = this.bot.inventory.items().find((one) => one.name === name);
    if (item === undefined) {
      throw new Setback(`carries no ${name}`);
    }
    if (this.bot.heldItem?.name !== name) {
      await this.bot.equip(item, "hand");
    }
  }

  /** Walks as far as the path planner finds a way, for at most so many seconds. */
  async walk(goal: goals.Goal, seconds: number): Promise<void> {
    const { bot } = this;
    const end = Date.now() + seconds * 1000;
    this.#trail = [];
    while (Date.now() < end) {
      await this.lookOut();
      let isInterrupted = false;
      const watch = setInterval(() => {
        if (this.#isDead || Date.now() > end || this.#attacker() !== null) {
          isInterrupted = true;
          bot.pathfinder.setGoal(null);
        }
      }, 200);
      try {
        await bot.pathfinder.goto(goal);
        return;
      } catch (error) {
        if (!isInterrupted) {
          throw new Setback(`no way there: ${(error as Error).message}`);
        }
      } finally {
        clearInterval(watch);
      }
    }
    throw new Setback(`not there after ${seconds} seconds`);
  }

  async walkNear(at: Vec3, near: number, seconds: number): Promise<void> {
    await this.walk(new goalKinds.GoalNear(at.x, at.y, at.z, near), seconds);
  }

  async walkToColumn(x: number, z: number, near: number, seconds: number): Promise<void> {
    await this.walk(new goalKinds.GoalNearXZ(x, z, near), seconds);
  }

  async dig(at: Vec3): Promise<void> {
    await this.lookOut();
    const block = this.block(at);
    if (!block.diggable) {
      throw new Setback(`${block.name} can't be dug`);
    }
    if (!this.canReach(at)) {
      throw new Setback(`${block.name} at ${at} is out of reach`);
    }
    if (block.harvestTools !== undefined) {
      const carriedOnes = PICKAXES.filter((name) => this.carried(name) > 0);
      const pickaxe = carriedOnes.find((name) => block.harvestTools?.[this.bot.registry.itemsByName[name]!.id] === true) ?? carriedOnes[0];
      if (pickaxe === undefined) {
        throw new Setback(`no pickaxe for ${block.name}`);
      }
      await this.hold(pickaxe);
    } else if (this.bot.heldItem?.name.endsWith("_pickaxe") === true) {
      // A pickaxe wears out on dirt as well.
      const other = this.bot.inventory.items().find((item) => !/_(pickaxe|sword)$/.test(item.name));
      if (other !== undefined) {
        await this.bot.equip(other, "hand");
      }
    }
    try {
      await this.bot.dig(block, true);
    } catch (error) {
      throw new Setback(`digging ${block.name}: ${(error as Error).message}`);
    }
  }

  /** Fills a block with something cheap, against a neighbour the player can click on. */
  async place(at: Vec3, names: string[]): Promise<void> {
    await this.lookOut();
    const name = names.find((one) => this.carried(one) > 0);
    if (name === undefined) {
      throw new Setback(`nothing to place at ${at}`);
    }
    const against = neighbours(at).find((next) => this.isSolid(next) && !["crafting_table", "furnace"].includes(this.block(next).name));
    if (against === undefined) {
      throw new Setback(`nothing to place against at ${at}`);
    }
    if (this.#standsPartlyIn(at)) {
      await this.stepTo(this.feet(), false, CENTRED);
    }
    await this.hold(name);
    try {
      await this.bot.placeBlock(this.block(against), at.minus(against));
    } catch (error) {
      if (this.block(at).name !== name) {
        throw new Setback(`placing ${name}: ${(error as Error).message}`);
      }
    }
  }

  /** The game places nothing where the player's shoulder is. */
  #standsPartlyIn(at: Vec3): boolean {
    const { x, y, z } = this.bot.entity.position;
    return Math.abs(at.x + 0.5 - x) < 0.5 + HALF_WIDTH && Math.abs(at.z + 0.5 - z) < 0.5 + HALF_WIDTH && at.y < y + 1.8 && at.y + 1 > y;
  }

  async fill(at: Vec3): Promise<void> {
    await this.place(at, FILLERS);
  }

  /** Digs until the block is open, also when gravel falls into it. When water or lava is behind it, it is closed again. */
  async open(at: Vec3): Promise<void> {
    for (let left = 12; left > 0; left -= 1) {
      if (!this.isSolid(at) || this.isFluid(at)) {
        break;
      }
      await this.dig(at);
      await wait(["gravel", "sand", "red_sand"].includes(this.block(at.offset(0, 1, 0)).name) ? 600 : TICK);
    }
    if (this.isSolid(at)) {
      throw new Setback(`the block at ${at} stays closed`);
    }
    const fluid = [at, ...neighbours(at)].find((next) => this.isFluid(next));
    if (fluid !== undefined) {
      const { name } = this.block(fluid);
      await this.fill(at);
      throw new Flooded(`${name} at ${fluid}`);
    }
  }

  /** One step of a tunnel or a staircase: opens what is in the way, sees to a floor, and goes there. */
  async tunnel(dx: number, dz: number, dy: -1 | 0 | 1): Promise<void> {
    const from = this.feet();
    const to = from.offset(dx, dy, dz);
    const headroom = dy === 1 ? [from.offset(0, 2, 0)] : dy === -1 ? [to.offset(0, 2, 0)] : [];
    for (const at of [...headroom, to.offset(0, 1, 0), to]) {
      await this.open(at);
    }
    const landing = dy === -1 ? this.#landingBelow(to) : undefined;
    const floor = to.offset(0, -1, 0);
    const hasFloor = landing !== undefined || this.isSolid(floor);
    if (!hasFloor) {
      if (dy === -1 && !neighbours(floor).some((next) => this.isSolid(next))) {
        // Over a wide drop there is nothing to build a stair on, only a bridge.
        return this.tunnel(dx, dz, 0);
      }
      await this.fill(floor);
    }
    await this.stepTo(landing ?? to, dy === 1, hasFloor ? undefined : CENTRED);
    this.#trail.push(from);
  }

  /** Where the player lands unhurt when stepping into the block, if there is dry ground close enough below it. */
  #landingBelow(at: Vec3): Vec3 | undefined {
    for (let depth = 0; depth <= SAFE_DROP; depth += 1) {
      const place = at.offset(0, -depth, 0);
      if (this.isFluid(place) || this.isSolid(place)) {
        return undefined;
      }
      if (this.isSolid(place.offset(0, -1, 0))) {
        return place;
      }
    }
    return undefined;
  }

  /** One step of a tunnel towards a block, along the longer side of the way there. */
  async tunnelTowards(target: Vec3, dy: -1 | 0 | 1): Promise<void> {
    const way = target.minus(this.feet());
    const isAlongX = Math.abs(way.x) >= Math.abs(way.z);
    await this.tunnel(isAlongX ? Math.sign(way.x) || 1 : 0, isAlongX ? 0 : Math.sign(way.z), dy);
  }

  async stepTo(to: Vec3, isUp: boolean, near = 0.25): Promise<void> {
    const { bot } = this;
    const middle = to.offset(0.5, 0, 0.5);
    const distance = () => Math.hypot(bot.entity.position.x - middle.x, bot.entity.position.z - middle.z);
    try {
      for (let left = 80; left > 0; left -= 1) {
        const isInWater = this.isFluid(this.feet());
        if (this.feet().equals(to) && distance() < near && (bot.entity.onGround || isInWater)) {
          return;
        }
        await bot.lookAt(middle.offset(0, 1.62, 0), true);
        bot.setControlState("forward", distance() >= near);
        bot.setControlState("sneak", near === CENTRED && distance() < 0.6);
        bot.setControlState("jump", (isUp || isInWater) && bot.entity.position.y < to.y - 0.1);
        await wait(TICK);
      }
    } finally {
      bot.clearControlStates();
    }
    throw new Setback(`couldn't step to ${to}, is at ${bot.entity.position}`);
  }

  /** Digs its way to something that lies nearby in the rock, until it is picked up. */
  async #digTo(drop: Entity): Promise<void> {
    for (let left = 8; left > 0; left -= 1) {
      await wait(300);
      if (this.bot.entities[drop.id] === undefined) {
        return;
      }
      const way = drop.position.floored().minus(this.feet());
      if (way.x === 0 && way.z === 0) {
        return;
      }
      await this.tunnelTowards(drop.position.floored(), Math.sign(way.y) as -1 | 0 | 1);
    }
  }

  /** Goes over what lies nearby: above ground on foot, below by digging to it. */
  async pickUp(names: string[], distance: number, isBelow = false): Promise<void> {
    const given = new Set<number>();
    for (let left = 8; left > 0; left -= 1) {
      const drop = this.bot.nearestEntity((entity) => entity.name === "item" && !given.has(entity.id)
        && names.includes(entity.getDroppedItem()?.name ?? "") && entity.position.distanceTo(this.bot.entity.position) < distance);
      if (drop === null) {
        return;
      }
      given.add(drop.id);
      try {
        if (isBelow) {
          await this.#digTo(drop);
        } else {
          await this.walkNear(drop.position.floored(), 0, 4);
        }
        await wait(300);
      } catch (error) {
        if (!(error instanceof Setback)) {
          throw error;
        }
        this.note("leaves a drop", { at: String(drop.position), from: String(this.bot.entity.position), why: error.message });
      }
    }
  }

  /** Puts a table or a furnace down, uses it, and takes it along again. */
  async withPlaced(name: string, use: (block: Block) => Promise<void>): Promise<void> {
    const at = await this.#roomFor();
    await this.place(at, [name]);
    try {
      await use(this.block(at));
    } finally {
      if (this.block(at).name === name) {
        await this.dig(at);
        await wait(300);
        await this.pickUp([name], 5, true);
      }
    }
  }

  async #roomFor(): Promise<Vec3> {
    const feet = this.feet();
    const sides = [new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1)].map((side) => feet.plus(side));
    const ready = (at: Vec3) => !this.isSolid(at) && !this.isFluid(at) && this.isSolid(at.offset(0, -1, 0));
    const free = sides.find(ready);
    if (free !== undefined) {
      return free;
    }
    const wall = sides.find((at) => this.isSolid(at) && this.isSolid(at.offset(0, -1, 0)));
    if (wall === undefined) {
      throw new Setback("no room to put something down");
    }
    await this.open(wall);
    return wall;
  }

  /** Walls itself in and waits until it is well again. */
  async rest(): Promise<void> {
    const { bot } = this;
    const feet = this.feet();
    this.note("rests", { health: bot.health, food: bot.food });
    for (const at of [...neighbours(feet), ...neighbours(feet.offset(0, 1, 0))]) {
      if (!at.equals(feet) && !at.equals(feet.offset(0, 1, 0)) && !this.isSolid(at)) {
        await this.fill(at);
      }
    }
    for (let left = 90; left > 0 && bot.health < 18 && bot.food >= FULL_ENOUGH; left -= 1) {
      await wait(1000);
      await this.lookOut();
    }
    this.note("rested", { health: bot.health });
  }
}
