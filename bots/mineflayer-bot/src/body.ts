import type { Bot } from "mineflayer";
import pathfinding from "mineflayer-pathfinder";
import type { Block } from "prismarine-block";
import type { Entity } from "prismarine-entity";
import type { Item } from "prismarine-item";
import type { goals } from "mineflayer-pathfinder";
import { setTimeout as wait } from "node:timers/promises";
import { Vec3 } from "vec3";
import { STONES } from "./needs.ts";
import { aimsAt, eyes, isClearTo, neighbours, seenBlocks, seesEntity } from "./sight.ts";
import { swimUp } from "./swim.ts";
import { Ways } from "./ways.ts";

const { Movements, pathfinder, goals: goalKinds } = pathfinding;

/** A step of the plan failed. What to do next is decided again from what the player carries. */
export class Setback extends Error {}
/** There is water, lava or a deep drop this way, so the tunnel has to go around. */
export class DeadEnd extends Setback {
  /** What is in the way, and where, if that is known. */
  readonly cause: { name: string; at: Vec3 } | undefined;

  constructor(why: string, cause?: { name: string; at: Vec3 }) {
    super(why);
    this.cause = cause;
  }
}
/** The game is over for now: time ran out, or the player has to leave. */
export class Over extends Error {}

/** How far a player reaches, from the eyes to the middle of a block. */
export const REACH = 4.4;
export const HEADINGS = [new Vec3(1, 0, 0), new Vec3(0, 0, 1), new Vec3(-1, 0, 0), new Vec3(0, 0, -1)];
const TICK = 50;
const HALF_WIDTH = 0.31;
/** How close to the middle of a block the player stands to have room on all sides. */
export const CENTRED = 0.12;
/** So much less health since it last looked out means that something hit it. */
const HURT = 2;
/** How many steps back into its tunnel are cover. */
const COVER = 3;
/** How far a player falls below the next step without being hurt. */
const SAFE_DROP = 2;
/** Milliseconds until the next blow is worth its full strength. */
const SWORD_REST = 640;
const PICKAXE_REST = 850;
const HAND_REST = 500;
/** From here on a player heals by itself. */
const FULL_ENOUGH = 18;
/** With so little health the next fight may be the last. */
export const WEAK = 10;
/** With less than this it can't run any more, and soon starves. */
const HUNGRY = 7;
export const MEATS = ["beef", "porkchop", "mutton", "chicken", "rabbit"];
const COOKED = MEATS.map((name) => `cooked_${name}`);
/** Worth eating as found, the best first. */
const FOODS = [...COOKED, "beef", "porkchop", "mutton", "bread", "baked_potato", "apple", "carrot", "rabbit", "sweet_berries", "melon_slice", "chicken"];
/** Mobs that attack, though the game's data doesn't call them hostile. */
const OTHER_ATTACKERS = ["slime", "magma_cube", "phantom"];
/** Mobs the game counts as hostile that leave a player alone who doesn't start it. */
const PEACEFUL_HOSTILES = ["enderman", "zombified_piglin"];
/** Seconds without a blow after which a mob is out of reach, and how long it is then left alone. */
const NO_BLOW = 8;
const LEFT_ALONE = 15;
/** So close a blow gets home. */
const ARMS_LENGTH = 3;
/** How many steps of a way it knows the player walks at a time. */
const LEG = 10;
/** Milliseconds the path planner thinks at a time, and when it found nothing in that. */
const THINKS = 40;
const THINKS_HARD = 1500;
/** What the path planner takes for impassable. */
const NO_WAY = 101;
/** How much longer than it should take the player goes on digging a block. */
const DIG_PATIENCE = 5000;
/** They open when a block is placed against them, and stay where they are until they are done. */
const WORKSTATIONS = ["crafting_table", "furnace"];
/** What is cheap to leave behind in a hole. */
const FILLERS = [...STONES, "dirt", "andesite", "diorite", "granite", "tuff", "cobbled_deepslate"];
/** The one to use up first comes first. The diamond one lasts longer than all the rest. */
const PICKAXES = ["diamond_pickaxe", "wooden_pickaxe", "stone_pickaxe", "iron_pickaxe"];
/** The hardest block a player digs through who isn't after it: more than this takes minutes without the right pickaxe. */
const HARDEST = 30;
const ARMOUR = { iron_helmet: "head", iron_chestplate: "torso", iron_leggings: "legs", iron_boots: "feet", shield: "off-hand" } as const;
const ARMOUR_SLOTS = { "head": 5, "torso": 6, "legs": 7, "feet": 8, "off-hand": 45 } as const;
const FIRST_SLOT = 5;
/** What the player keeps when its pockets fill up, and how many stacks of stone and dirt to fill holes with. */
const KEPT = /pickaxe|sword|shield|bucket|iron|diamond|gold|coal|_log$|_planks$|stick|crafting_table|furnace|flint|obsidian|netherrack|^basalt|^blackstone|^soul_s/;
const KEPT_FILLERS = 3;
const BLOCKS_TO_STAND_ON = 64;
const FREE_SLOTS = 4;
/** The player goes up to these behind its shield, and holds it up between its blows. */
const SHOOTERS = ["skeleton", "stray", "bogged", "parched", "pillager", "piglin"];
/** They fall when what is below them is gone, as soon as something beside them changes. */
const LOOSE = ["gravel", "sand", "red_sand"];
/** Bubbles of air, two of them to one that is drawn, when it can breathe and when it has to come up. */
const FULL_AIR = 20;
const LITTLE_AIR = 6;
/** Milliseconds it takes at most to come up and breathe in. */
const LONGEST_RISE = 15_000;
const BREAKS_FALL = ["vine", "water"];
/** Blocks one falls without being hurt, and each one more costs a point of health. */
const HARMLESS_FALL = 3;
/** How far around it on top of a tree it looks for a way down, and for how many milliseconds. */
const CROWN = 7;
const LONGEST_LOOK = 3000;
/** The health that has to be left after a fall. */
const LEFT_AFTER_FALL = 4;
/** Milliseconds it takes at most to come down, along vines as well. */
const LONGEST_FALL = 15_000;
/** What the sea looks like from above. */
const SEA = ["water", "ice", "packed_ice", "kelp", "seagrass", "tall_seagrass"];
/** How much higher or lower the land may be a little further on. */
const HILL = 40;
/** What gives dirt when it is dug by hand. */
const EARTH = ["dirt", "grass_block", "podzol", "mycelium"];
/** Lava, and all that is under water. */
const FLUIDS = ["water", "lava", "seagrass", "tall_seagrass", "kelp", "kelp_plant", "bubble_column"];

const attacks = ({ type, name = "" }: Entity) =>
  (type === "hostile" || OTHER_ATTACKERS.includes(name)) && !PEACEFUL_HOSTILES.includes(name);

export type Note = (what: string, more?: Record<string, unknown>) => void;

/** What the player's hands and feet do: walking, digging, placing, picking up and fighting, each with a time limit. */
export class Body {
  readonly bot: Bot;
  readonly note: Note;
  #isDead = false;
  /** Where the tunnel dug last came from, the newest place last. */
  #trail: Vec3[] = [];
  /** How many tables and furnaces of the player's stand in the world. */
  #placed = 0;
  /** Mobs out of reach, by their id, with the time until which they are left alone. */
  readonly #leftAlone = new Map<number, number>();
  /** The ways the player has gone in each dimension. */
  readonly #ways: Map<string, Ways>;
  /** Where the player died and whether what it carried burnt there. The next thing it does is told. */
  #death: { at: Vec3; dimension: string; isBurnt: boolean } | undefined;
  #digsByHand = false;
  #staysOutside = false;
  /** While it frees itself or picks up dirt to build with, it does nothing else but fight. */
  #isBusy = false;
  /** Its health when it last looked out. */
  #healthBefore = 0;
  readonly #isOver: () => boolean;

  constructor(bot: Bot, ways: Map<string, Ways>, note: Note, isOver: () => boolean) {
    this.bot = bot;
    this.#ways = ways;
    this.#isOver = isOver;
    this.note = note;
    bot.loadPlugin(pathfinder);
    const moves = new Movements(bot);
    // The path planner also knows the blocks inside the rock, so it may dig through nothing but leaves.
    for (const block of bot.registry.blocksArray) {
      if (!block.name.endsWith("_leaves")) {
        moves.blocksCantBreak.add(block.id);
      }
    }
    // It takes only water itself for something to swim in, and not what grows in it.
    FLUIDS.forEach((name) => moves.liquids.add(bot.registry.blocksByName[name]!.id));
    swimUp(moves);
    moves.exclusionAreasStep = [(block) => this.#staysOutside && block.skyLight === 0 ? NO_WAY : 0];
    moves.allowParkour = false;
    // Counted from the feet down to the block it lands on.
    moves.maxDropDown = SAFE_DROP + 2;
    // It would place blocks against sides the player can't see.
    moves.scafoldingBlocks = [];
    moves.allow1by1towers = false;
    // Running makes hungry, and there is little to eat below ground.
    moves.allowSprinting = false;
    bot.pathfinder.setMovements(moves);
    bot.pathfinder.thinkTimeout = 4000;
    bot.on("death", () => {
      this.#isDead = true;
      this.#trail = [];
      const at = bot.entity.position.floored();
      this.#death = { at, dimension: bot.game.dimension, isBurnt: bot.blockAt(at)?.name === "lava" };
    });
    bot.on("spawn", () => { this.#isDead = false; });
    bot.on("respawn", () => { this.#trail = []; });
    bot.on("physicsTick", () => {
      if (!this.#isDead && bot.entity.onGround && bot.blockAt(bot.entity.position) !== null) {
        this.ways().add(this.feet());
      }
    });
  }

  /** What is in the player's pockets and hands and what it wears. */
  readonly carried = (name: string): number =>
    this.bot.inventory.slots.slice(FIRST_SLOT).filter((item) => item?.name === name).reduce((sum, item) => sum + item!.count, 0);

  /** The ways it has gone in the dimension it is in. */
  ways(): Ways {
    const { dimension } = this.bot.game;
    const known = this.#ways.get(dimension) ?? new Ways();
    this.#ways.set(dimension, known);
    return known;
  }

  /** Where the player died since this was asked last. */
  get hasDied(): boolean {
    return this.#death !== undefined;
  }

  takeDeath(): { at: Vec3; dimension: string; isBurnt: boolean } | undefined {
    const death = this.#death;
    this.#death = undefined;
    return death;
  }

  /** Puts on what it carries and doesn't wear. */
  async wear(): Promise<void> {
    for (const [name, place] of Object.entries(ARMOUR)) {
      const item = this.bot.inventory.items().find((one) => one.name === name);
      if (item !== undefined && this.bot.inventory.slots[ARMOUR_SLOTS[place]] == null) {
        await this.attempt(`putting on ${name}`, this.bot.equip(item, place));
        this.note("wears", { name });
      }
    }
  }

  /** The stacks it has no use for. */
  #junk(): Item[] {
    let fillers = 0;
    let gravel = 0;
    return this.bot.inventory.items().toSorted((one, other) => other.count - one.count).filter(({ name }) => {
      if (KEPT.test(name) || FOODS.includes(name)) {
        return false;
      }
      if (name === "gravel") {
        gravel += 1;
        return gravel > 1;
      }
      fillers += Number(FILLERS.includes(name));
      return !FILLERS.includes(name) || fillers > KEPT_FILLERS;
    });
  }

  async #throwAway(item: Item): Promise<void> {
    await this.attempt(`throwing away ${item.name}`, this.bot.tossStack(item));
  }

  /** Throws away stone and the like behind it before its pockets are full, so that ore still fits in. */
  async tidy(): Promise<void> {
    const { bot } = this;
    if (bot.inventory.emptySlotCount() >= FREE_SLOTS) {
      return;
    }
    const junk = this.#junk();
    // What lies beside the player it picks up again, so it takes the junk some steps back first.
    const back: Vec3[] = [];
    for (let last = this.#trail.at(-1); back.length < COVER && last !== undefined && last.y - this.feet().y <= 1; last = this.#trail.at(-1)) {
      back.unshift(this.feet());
      await this.goBack(1);
    }
    const behind = this.#trail.at(-2);
    if (behind !== undefined) {
      await bot.lookAt(behind.offset(0.5, 1.6, 0.5), true);
    }
    for (const item of junk) {
      await this.#throwAway(item);
    }
    for (const at of back) {
      const from = this.feet();
      await this.stepTo(at, at.y > from.y);
      this.#trail.push(from);
    }
    this.note("tidies up", { stacks: junk.length });
  }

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

  isWet(): boolean {
    return this.isFluid(this.feet()) || this.isFluid(this.feet().offset(0, 1, 0));
  }

  canReach(at: Vec3): boolean {
    return eyes(this.bot).distanceTo(at.offset(0.5, 0.5, 0.5)) <= REACH;
  }

  #hasToLeave(): boolean {
    return this.#placed === 0 && this.#isOver();
  }

  /** Before each thing the player does: whoever attacks comes first. It doesn't leave while its table or furnace stands. */
  async lookOut(): Promise<void> {
    if (this.#hasToLeave()) {
      throw new Over();
    }
    if (this.hasDied) {
      await this.comeBack();
      throw new Setback("died");
    }
    if (this.#hasToBreathe()) {
      await this.surface();
    }
    if (!this.#isBusy) {
      await this.#digFree();
    }
    await this.#fight();
    if (this.#isBusy) {
      return;
    }
    await this.#takeCover();
    if (this.#trail.length > 0 && this.isWet()) {
      this.note("gets out of the water");
      while (this.#trail.length > 0 && this.isWet()) {
        await this.goBack(1);
      }
      throw new DeadEnd("the tunnel is flooded", { name: "flood", at: this.feet() });
    }
  }

  /** Whether its head is under water, with only water between it and the open. */
  isUnderOpenWater(): boolean {
    const isWater = (at: Vec3) => this.isFluid(at) && this.block(at).name !== "lava";
    let at = this.feet().offset(0, 1, 0);
    if (!isWater(at)) {
      return false;
    }
    while (isWater(at)) {
      at = at.offset(0, 1, 0);
    }
    return !this.isSolid(at);
  }

  /** Whether its air runs out where it can come up for more. */
  #hasToBreathe(): boolean {
    return (this.bot.oxygenLevel ?? FULL_AIR) <= LITTLE_AIR && this.isUnderOpenWater();
  }

  async surface(): Promise<void> {
    const { bot } = this;
    this.note("comes up for air", { at: String(this.feet()), health: bot.health });
    bot.setControlState("jump", true);
    for (let left = LONGEST_RISE / TICK; left > 0 && !this.#isDead && (bot.oxygenLevel < FULL_AIR || this.isUnderOpenWater()); left -= 1) {
      await wait(TICK);
    }
    bot.setControlState("jump", false);
  }

  /** Whoever is buried by gravel or sand gets out from under it, or digs out what is around their head. */
  async #digFree(): Promise<void> {
    const head = () => this.feet().offset(0, 1, 0);
    // In a dimension just entered the blocks may not be there yet.
    const isBuried = () => LOOSE.includes(this.bot.blockAt(head())?.name ?? "");
    if (!isBuried()) {
      return;
    }
    const from = this.feet();
    this.note("digs itself free", { from: this.block(head()).name });
    await this.whileBusy(async () => {
      const back = this.#trail.pop();
      if (back !== undefined) {
        await this.#getOutTo(back);
      }
      // What lies above comes down after it.
      for (let calm = 0; calm < 10 && !this.#isDead;) {
        if (isBuried()) {
          await this.attempt("digging free", this.#digInTime(this.block(head())));
          calm = 0;
        } else {
          await wait(TICK);
          calm += 1;
        }
      }
    });
    this.#healthBefore = this.bot.health;
    if (!this.feet().equals(from)) {
      throw new Setback("got out from under what fell on it");
    }
  }

  /** Out of the block it is in, to a side where there is room. */
  async #getOutTo(side: Vec3): Promise<void> {
    const { bot } = this;
    const middle = side.offset(0.5, 1.62, 0.5);
    await bot.lookAt(middle, true);
    bot.setControlState("forward", true);
    // Any further from the middle it would still stand on the edge of a block beside it.
    const isOff = () => Math.max(Math.abs(bot.entity.position.x - middle.x), Math.abs(bot.entity.position.z - middle.z)) < 0.2;
    for (let left = 15; left > 0 && !isOff(); left -= 1) {
      await wait(TICK);
    }
    bot.clearControlStates();
  }

  async whileBusy(doing: () => Promise<void>): Promise<void> {
    this.#isBusy = true;
    try {
      await doing();
    } finally {
      this.#isBusy = false;
    }
  }

  /** Digs dirt around itself by hand to build with, as far as it is there and in reach. */
  async collectDirt(count: number): Promise<void> {
    const from = this.feet();
    this.note("collects dirt");
    await this.whileBusy(() => this.byHand(async () => {
      for (let left = 2 * count; left > 0 && this.carried("dirt") < count; left -= 1) {
        const earth = seenBlocks(this.bot, EARTH, 5, 40).find((at) => this.canReach(at) && at.y >= from.y - 1 && !at.equals(from.offset(0, -1, 0)) &&
           !neighbours(at).some((next) => this.isFluid(next)));
        if (earth === undefined) {
          break;
        }
        await this.dig(earth);
        await wait(300);
        await this.pickUp(["dirt"], 4);
      }
    }));
  }

  /** What the trail is up to a place on it, or all of it when the place isn't on it. */
  #trailTo(at: Vec3): Vec3[] {
    const index = this.#trail.findIndex((other) => other.equals(at));
    return index < 0 ? this.#trail : this.#trail.slice(0, index);
  }

  /** Goes back up the tunnel it dug, at most so many steps, and says how many it went. */
  async goBack(steps: number): Promise<number> {
    for (let gone = 0; gone < steps; gone += 1) {
      const last = this.#trail.pop();
      if (last === undefined) {
        return gone;
      }
      const floor = last.offset(0, -1, 0);
      if (!this.isSolid(floor) && this.block(floor).name !== "water") {
        // It may have opened it itself since, to get at lava.
        await this.fill(floor);
      }
      await this.stepTo(last, last.y > this.feet().y);
    }
    return steps;
  }

  /** Whoever is hurt by something it doesn't see, like arrows from the dark, goes back into its tunnel and closes it. */
  async #takeCover(): Promise<void> {
    const { health } = this.bot;
    const isHurt = health <= this.#healthBefore - HURT;
    this.#healthBefore = health;
    if (!isHurt || this.#trail.length === 0 || this.isWet()) {
      return;
    }
    const from = this.feet();
    this.note("takes cover", { at: String(from), health });
    let last = from;
    for (let left = COVER; left > 0 && this.#trail.length > 0; left -= 1) {
      last = this.feet();
      await this.goBack(1);
    }
    await this.#close(last);
    throw new DeadEnd("something shoots from the dark", { name: "shooter", at: from });
  }

  /** Closes the step of its tunnel beside it. */
  async #close(step: Vec3): Promise<void> {
    // Against the lower one, once it is there, nothing can be placed from below.
    for (const at of [step.offset(0, 1, 0), step]) {
      if (!this.isSolid(at) && !at.equals(this.feet().offset(0, 1, 0))) {
        await this.fill(at);
      }
    }
  }

  /** Closes every way to where it stands. */
  async #closeIn(): Promise<void> {
    const feet = this.feet();
    const head = feet.offset(0, 1, 0);
    // From the top down, for against what is placed lower nothing can be placed from below.
    for (const at of [...neighbours(head), ...neighbours(feet)]) {
      if (!at.equals(feet) && !at.equals(head) && !this.isSolid(at)) {
        await this.fill(at);
      }
    }
  }

  /** Digs itself in, closes the way in behind it, waits there and comes out again. */
  async shelterUntil(isOver: () => boolean): Promise<void> {
    await this.byHand(async () => {
      for (let left = COVER; left > 0; left -= 1) {
        await this.tunnelToOneOf(HEADINGS, -1);
      }
    });
    const out = this.#trail.slice(-COVER).reverse();
    await this.#closeIn();
    while (!isOver()) {
      await this.lookOut();
      await this.eatIfNeeded();
      await wait(1000);
    }
    await this.byHand(async () => {
      for (const step of out) {
        await this.open(this.feet().offset(0, 2, 0));
        await this.open(step.offset(0, 1, 0));
        await this.open(step);
        await this.stepTo(step, true);
      }
    });
  }

  /** Waits until it is alive again after a death. */
  async comeBack(): Promise<void> {
    for (let left = 200; this.#isDead && left > 0; left -= 1) {
      await wait(TICK);
    }
    await wait(1000);
  }

  #attacker(): Entity | null {
    const { bot } = this;
    const distance = (entity: Entity) => entity.position.distanceTo(bot.entity.position);
    // A creeper that comes within reach after all is about to blow up.
    const isLeftAlone = (entity: Entity) => (this.#leftAlone.get(entity.id) ?? 0) >= Date.now() && !(entity.name === "creeper" && distance(entity) < ARMS_LENGTH);
    return bot.nearestEntity((entity) => attacks(entity) && !isLeftAlone(entity) && distance(entity) < 6 && seesEntity(bot, entity));
  }

  async #fight(): Promise<void> {
    if (this.#attacker() === null) {
      return;
    }
    const first = this.#attacker()?.name;
    this.note("fight", { mob: first, health: this.bot.health });
    await this.strike(() => this.#attacker(), 30);
    this.note("fight over", { mob: first, health: this.bot.health });
    this.#healthBefore = this.bot.health;
  }

  /** Hits whatever `find` gives until there is nothing left, at arm's length: it steps back from what comes close. */
  async strike(find: () => Entity | null, seconds: number): Promise<void> {
    const { bot } = this;
    const weapon = ["stone_sword", ...PICKAXES.toReversed()].find((name) => this.carried(name) > 0);
    if (weapon !== undefined) {
      await this.hold(weapon);
    }
    const rest = weapon === undefined ? HAND_REST : weapon === "stone_sword" ? SWORD_REST : PICKAXE_REST;
    const hasShield = bot.inventory.slots[ARMOUR_SLOTS["off-hand"]]?.name === "shield";
    /** Behind its shield a player is slow. */
    let isShielded = false;
    const start = Date.now();
    let hit = 0;
    try {
      for (const end = Date.now() + seconds * 1000; Date.now() < end && !this.#isDead;) {
        const mob = find();
        if (mob === null) {
          return;
        }
        if (Date.now() - Math.max(hit, start) > NO_BLOW * 1000) {
          this.#leftAlone.set(mob.id, Date.now() + LEFT_ALONE * 1000);
          return;
        }
        await bot.lookAt(mob.position.offset(0, mob.height * 0.7, 0), true);
        const distance = mob.position.distanceTo(bot.entity.position);
        const isResting = Date.now() - hit < rest - 150;
        const shoots = SHOOTERS.includes(mob.name ?? "");
        const wantsShield = hasShield && ((shoots && distance >= 3) || (isResting && distance < 4 && (shoots || mob.name === "creeper")));
        if (wantsShield !== isShielded) {
          wantsShield ? bot.activateItem(true) : bot.deactivateItem();
          isShielded = wantsShield;
        }
        if (distance < ARMS_LENGTH && Date.now() - hit >= rest) {
          bot.attack(mob);
          hit = Date.now();
        }
        bot.setControlState("sneak", isShielded);
        bot.setControlState("back", attacks(mob) && this.#canStep(mob, -1) && (distance < 2.2 || (isResting && distance < 3)));
        bot.setControlState("forward", !isResting && distance >= 2.8 && mob.name !== "creeper" && this.#canStep(mob, 1));
        // In water it has to swim, or it sinks.
        bot.setControlState("jump", (bot.entity as { isCollidedHorizontally?: boolean }).isCollidedHorizontally === true && distance >= 2.8 || this.isWet());
        await wait(TICK);
      }
    } finally {
      if (isShielded) {
        bot.deactivateItem();
      }
      bot.clearControlStates();
    }
  }

  /** Whether the player can step towards a mob (1) or away from it (-1) without a fall, water or lava. */
  #canStep(mob: Entity, side: 1 | -1): boolean {
    const way = mob.position.minus(this.bot.entity.position);
    const length = (Math.hypot(way.x, way.z) || 1) * side;
    const next = this.bot.entity.position.offset(way.x / length * 0.9, 0.2, way.z / length * 0.9).floored();
    const isStepUp = side === 1 && this.isSolid(next);
    const place = isStepUp ? next.offset(0, 1, 0) : next;
    const isOpen = !this.isSolid(place) && !this.isSolid(place.offset(0, 1, 0));
    const landing = isOpen ? this.#landingBelow(place) : undefined;
    return landing !== undefined && (side === 1 || landing.equals(place));
  }

  /** What the game's library does for the player. Its failures are setbacks like any other. */
  async attempt<Result>(what: string, doing: Promise<Result>): Promise<Result> {
    try {
      return await doing;
    } catch (error) {
      throw new Setback(`${what}: ${(error as Error).message}`);
    }
  }

  /** Whether it is so hurt or hungry that it has to find something to eat before anything else. */
  isInNeedOfFood(): boolean {
    const { health, food } = this.bot;
    return !FOODS.some((name) => this.carried(name) > 0) && (food < HUNGRY || (health <= WEAK && food < FULL_ENOUGH));
  }

  /** Eats when it is hurt or hungry. */
  async eatIfNeeded(): Promise<void> {
    if (this.bot.health <= 14 || this.bot.food < HUNGRY) {
      await this.eat();
    }
  }

  /** Eats what it carries until it is full enough to heal. */
  async eat(): Promise<void> {
    while (this.bot.food < FULL_ENOUGH) {
      const food = FOODS.find((name) => this.carried(name) > 0);
      if (food === undefined) {
        return;
      }
      await this.hold(food);
      await this.attempt(`eating ${food}`, this.bot.consume());
      this.note("ate", { food, now: this.bot.food });
    }
  }

  async hold(name: string): Promise<void> {
    const item = this.bot.inventory.items().find((one) => one.name === name);
    if (item === undefined) {
      throw new Setback(`carries no ${name}`);
    }
    if (this.bot.heldItem?.name !== name) {
      await this.attempt(`holding ${name}`, this.bot.equip(item, "hand"));
    }
  }

  /** Walks as far as the path planner finds a way, for at most so many seconds. */
  async walk(goal: goals.Goal, seconds: number): Promise<void> {
    const { bot } = this;
    const end = Date.now() + seconds * 1000;
    this.#trail = [];
    bot.pathfinder.tickTimeout = THINKS;
    while (Date.now() < end) {
      await this.lookOut();
      let isInterrupted = false;
      const watch = setInterval(() => {
        if (this.hasDied || Date.now() > end || this.#hasToLeave() || this.#attacker() !== null) {
          isInterrupted = true;
          bot.pathfinder.setGoal(null);
        }
      }, 200);
      try {
        await bot.pathfinder.goto(goal);
      } catch (error) {
        if (!isInterrupted) {
          throw new Setback(`no way there: ${(error as Error).message}`);
        }
      } finally {
        clearInterval(watch);
        bot.pathfinder.setGoal(null);
      }
      // On mud or a path the player stands a little lower than the block it is in for the planner.
      const at = bot.entity.position.floored();
      if (goal.isEnd(at as never) || goal.isEnd(at.offset(0, 1, 0) as never)) {
        return;
      }
      if (isInterrupted) {
        continue;
      }
      // The planner also ends without a word when it hasn't found anything nearer yet.
      if (bot.pathfinder.tickTimeout === THINKS_HARD) {
        throw new Setback("no way there: the planner found none");
      }
      bot.pathfinder.tickTimeout = THINKS_HARD;
    }
    throw new Setback(`not there after ${seconds} seconds`);
  }

  isOnTree(): boolean {
    return /_(leaves|log)$/.test(this.block(this.feet().offset(0, -1, 0)).name);
  }

  /** How much it hurts to go down from here in this column, or nothing when it isn't deep. Vines and water break a fall. */
  #hurtOfFall(from: Vec3): number | undefined {
    let fallen = 0;
    for (let at = from; ; at = at.offset(0, -1, 0)) {
      const block = this.bot.blockAt(at, false);
      if (block === null || block.name === "lava") {
        return Infinity;
      }
      if (block.boundingBox === "block") {
        return from.y - at.y <= SAFE_DROP ? undefined : Math.max(0, fallen - 1 - HARMLESS_FALL);
      }
      fallen = BREAKS_FALL.includes(block.name) ? 1 : fallen + 1;
    }
  }

  /** Gets down from a tree where no way leads down, at the place around it where the fall hurts least. */
  async getDown(): Promise<void> {
    const feet = this.feet();
    const ways: { edge: Vec3; into: Vec3; hurt: number }[] = [];
    for (let x = -CROWN; x <= CROWN; x += 1) {
      for (let z = -CROWN; z <= CROWN; z += 1) {
        for (let y = -CROWN; y <= SAFE_DROP; y += 1) {
          const edge = feet.offset(x, y, z);
          if (!this.isSolid(edge.offset(0, -1, 0)) || this.isSolid(edge) || this.isSolid(edge.offset(0, 1, 0))) {
            continue;
          }
          for (const into of HEADINGS.map((side) => edge.plus(side)).filter((at) => !this.isSolid(at) && !this.isSolid(at.offset(0, 1, 0)))) {
            const hurt = this.#hurtOfFall(into);
            if (hurt !== undefined && hurt < this.bot.health - LEFT_AFTER_FALL) {
              ways.push({ edge, into, hurt });
            }
          }
        }
      }
    }
    const until = Date.now() + LONGEST_LOOK;
    const way = ways.toSorted((one, other) => one.hurt - other.hurt || one.edge.distanceTo(feet) - other.edge.distanceTo(feet))
      .find(({ edge }) => edge.equals(feet) || (Date.now() < until && this.seesPath(edge, 0)));
    if (way === undefined) {
      return this.#digDownTree();
    }
    this.note("gets down from the tree", { at: String(way.edge), hurt: way.hurt });
    if (!way.edge.equals(feet)) {
      try {
        await this.walkNear(way.edge, 0, 10);
      } catch (error) {
        if (!(error instanceof Setback) || this.hasDied) {
          throw error;
        }
        return this.#digDownTree();
      }
    }
    await this.#getOutTo(way.into);
    await this.#fallDown(way.into);
    if (!this.#isDead && this.feet().y >= way.edge.y) {
      await this.#digDownTree();
    }
  }

  /** Through the leaves or down the trunk it may come to where a way leads down. */
  async #digDownTree(): Promise<void> {
    const feet = this.feet();
    const hurt = this.#hurtOfFall(feet.offset(0, -2, 0));
    if (hurt !== undefined && hurt + 1 >= this.bot.health - LEFT_AFTER_FALL) {
      throw new Setback(`a deep drop below ${feet}`);
    }
    await this.dig(feet.offset(0, -1, 0));
    await this.#fallDown(feet);
  }

  /** Keeps to the middle of a column until it stands on something, for only there the vines hold it. */
  async #fallDown(column: Vec3): Promise<void> {
    const { bot } = this;
    const off = () => Math.hypot(bot.entity.position.x - column.x - 0.5, bot.entity.position.z - column.z - 0.5);
    await wait(2 * TICK);
    for (let left = LONGEST_FALL / TICK; left > 0 && !this.#isDead && !bot.entity.onGround; left -= 1) {
      await bot.lookAt(new Vec3(column.x + 0.5, eyes(bot).y, column.z + 0.5), true);
      bot.setControlState("forward", off() > 0.15);
      await wait(TICK);
    }
    bot.clearControlStates();
    this.#healthBefore = bot.health;
  }

  async walkNear(at: Vec3, near: number, seconds: number): Promise<void> {
    await this.walk(new goalKinds.GoalNear(at.x, at.y, at.z, near), seconds);
  }

  /** Whether daylight comes in where it is, by day. */
  isOutside(): boolean {
    return (this.bot.blockAt(eyes(this.bot))?.skyLight ?? 0) > 0;
  }

  /** Whether there is nothing but water or ice on top over most of the way this far ahead. */
  isSeaAhead(direction: Vec3, distance: number): boolean {
    const isSea = [1 / 3, 2 / 3, 1].map((part) => this.bot.entity.position.plus(direction.scaled(part * distance)).floored()).filter((at) => {
      for (let y = at.y + HILL; y > at.y - HILL; y -= 1) {
        const block = this.bot.blockAt(new Vec3(at.x, y, at.z), false);
        if (block !== null && block.name !== "air") {
          return SEA.includes(block.name);
        }
      }
      return false;
    });
    return isSea.length >= 2;
  }

  /** Walks to somewhere above or below a place. Whoever sets out under the open sky doesn't walk down into a cave on the way. */
  async walkToColumn(x: number, z: number, near: number, seconds: number): Promise<void> {
    this.#staysOutside = this.isOutside();
    try {
      await this.walk(new goalKinds.GoalNearXZ(x, z, near), seconds);
    } finally {
      this.#staysOutside = false;
    }
  }

  /**
   * Goes to a place it has been in, the way it knows. Where the path planner finds no way between two places on it, a block
   * is in the way, and the player digs on to the next.
   */
  async goTo(target: Vec3): Promise<void> {
    const ways = this.ways();
    const start = ways.nearest(this.feet());
    const way = start === undefined ? undefined : ways.between(start, target);
    if (way === undefined) {
      return this.walkNear(target, 1, 40);
    }
    for (let next = 0; next < way.length - 1 || !this.feet().equals(target);) {
      next = Math.min(next + LEG, way.length - 1);
      const at = way[next]!;
      const near = next === way.length - 1 ? 0 : 1;
      if (this.seesPath(at, near)) {
        await this.walkNear(at, near, 20);
        continue;
      }
      for (let left = 2 * LEG; left > 0 && !this.feet().equals(at); left -= 1) {
        await this.tunnelTowards(at, Math.sign(at.y - this.feet().y) as -1 | 0 | 1);
      }
      if (!this.feet().equals(at)) {
        throw new Setback(`couldn't dig on to ${at}`);
      }
    }
  }

  /** Whether the path planner has a whole path there: without one it walks off to wherever may be nearer. */
  seesPath(at: Vec3, near: number): boolean {
    const { pathfinder: planner } = this.bot;
    planner.tickTimeout = THINKS_HARD;
    return planner.getPathTo(planner.movements, new goalKinds.GoalNear(at.x, at.y, at.z, near)).status === "success";
  }

  /** Whether one of the pickaxes it carries gets something out of this block. */
  canHarvest(name: string): boolean {
    const { harvestTools } = this.bot.registry.blocksByName[name]!;
    return harvestTools === undefined || PICKAXES.some((pickaxe) => this.carried(pickaxe) > 0 && harvestTools[this.bot.registry.itemsByName[pickaxe]!.id] === true);
  }

  async dig(at: Vec3): Promise<void> {
    await this.lookOut();
    const block = this.block(at);
    if (block.diggable && (block.hardness ?? 0) > HARDEST && !this.canHarvest(block.name)) {
      throw new DeadEnd(`${block.name} at ${at}`, { name: block.name, at });
    }
    if (!block.diggable) {
      throw new Setback(`${block.name} can't be dug`);
    }
    if (!this.canReach(at)) {
      throw new Setback(`${block.name} at ${at} is out of reach`);
    }
    if (block.harvestTools !== undefined) {
      const carriedOnes = PICKAXES.filter((name) => this.carried(name) > 0);
      const pickaxe = carriedOnes.find((name) => block.harvestTools?.[this.bot.registry.itemsByName[name]!.id] === true) ?? carriedOnes[0];
      if (pickaxe !== undefined) {
        await this.hold(pickaxe);
      } else if (!this.#digsByHand) {
        throw new Setback(`no pickaxe for ${block.name}`);
      }
    } else if (this.bot.heldItem?.name.endsWith("_pickaxe") === true) {
      // A pickaxe wears out on dirt as well.
      const other = this.bot.inventory.items().find((item) => !/_(pickaxe|sword)$/.test(item.name));
      if (other !== undefined) {
        await this.attempt(`holding ${other.name}`, this.bot.equip(other, "hand"));
      }
    }
    if (!await this.#digUndisturbed(block)) {
      if (this.#hasToBreathe()) {
        // Afloat it digs so slowly that its air would run out again each time.
        throw new Setback(`no air to dig ${block.name}`);
      }
      await this.dig(at);
    }
  }

  /** The library waits without end for a block that doesn't turn into air. */
  async #digInTime(block: Block): Promise<void> {
    const time = this.bot.digTime(block) + DIG_PATIENCE;
    let clock: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, failed) => {
      clock = setTimeout(() => failed(new Error(`not through after ${time} ms`)), time);
    });
    try {
      await Promise.race([this.bot.dig(block, true), late]);
    } finally {
      clearTimeout(clock);
    }
  }

  /** Digs a block, and says whether it got through before something attacked or its air ran out. */
  async #digUndisturbed(block: Block): Promise<boolean> {
    let isDisturbed = false;
    const watch = setInterval(() => {
      if (this.#isDead || this.#attacker() !== null || this.#hasToBreathe()) {
        isDisturbed = true;
        this.bot.stopDigging();
      }
    }, 250);
    try {
      await this.#digInTime(block);
      return true;
    } catch (error) {
      if (isDisturbed) {
        return false;
      }
      throw new Setback(`digging ${block.name}: ${(error as Error).message}`);
    } finally {
      clearInterval(watch);
    }
  }

  /** Places a block against a side of a neighbour the crosshair gets to. */
  async place(at: Vec3, names: string[]): Promise<void> {
    await this.lookOut();
    const name = names.find((one) => this.carried(one) > 0);
    if (name === undefined) {
      throw new Setback(`nothing to place at ${at}`);
    }
    if (this.#standsPartlyIn(at)) {
      await this.stepTo(this.feet(), false, CENTRED);
    }
    // Nothing goes where a flower grows.
    if (!this.isSolid(at) && !this.isFluid(at) && !this.block(at).name.endsWith("air") && this.canReach(at)) {
      await this.dig(at);
    }
    await this.hold(name);
    try {
      const against = this.#sideFor(at) ?? await this.#leanOver(at);
      await this.bot.placeBlock(this.block(against), at.minus(against));
    } catch (error) {
      if (error instanceof Setback) {
        throw error;
      }
      if (this.block(at).name !== name) {
        throw new Setback(`placing ${name}: ${(error as Error).message}`);
      }
    } finally {
      this.bot.clearControlStates();
    }
    // No way back leads through what is filled now.
    this.#trail = this.#trail.slice(this.#trail.findLastIndex((other) => other.equals(at)) + 1);
  }

  /** The neighbour to place a block against, if the crosshair gets to one from here. */
  #sideFor(at: Vec3): Vec3 | undefined {
    return neighbours(at).find((next) => this.isSolid(next) && !WORKSTATIONS.includes(this.block(next).name)
      && aimsAt(this.bot, next, at.minus(next)));
  }

  /** Sneaks over the edge, as far as sneaking holds the player, until there is a side to place against. */
  async #leanOver(at: Vec3): Promise<Vec3> {
    const { bot } = this;
    if (neighbours(at).some((next) => this.isSolid(next))) {
      bot.setControlState("sneak", true);
      for (let left = 30; left > 0; left -= 1) {
        await bot.lookAt(new Vec3(at.x + 0.5, eyes(bot).y, at.z + 0.5), true);
        bot.setControlState("forward", true);
        await wait(TICK);
        const side = this.#sideFor(at);
        if (side !== undefined && !this.#standsPartlyIn(at)) {
          bot.setControlState("forward", false);
          return side;
        }
      }
    }
    throw new Setback(`nothing to place against at ${at}`);
  }

  /** The game places nothing where the player's shoulder is. */
  #standsPartlyIn(at: Vec3): boolean {
    const { x, y, z } = this.bot.entity.position;
    return Math.abs(at.x + 0.5 - x) < 0.5 + HALF_WIDTH && Math.abs(at.z + 0.5 - z) < 0.5 + HALF_WIDTH && at.y < y + 1.8 && at.y + 1 > y;
  }

  canBuild(): boolean {
    return FILLERS.some((name) => this.carried(name) > 0);
  }

  async fill(at: Vec3): Promise<void> {
    if (!this.#isBusy && !this.canBuild()) {
      const from = this.feet();
      await this.collectDirt(4);
      if (!this.feet().equals(from)) {
        await this.walkNear(from, 0, 5);
      }
    }
    await this.place(at, FILLERS);
  }

  /** Whether this is water or lava that a bucket takes up: a source, not what flows from one. */
  isSource(at: Vec3, name: string): boolean {
    const block = this.block(at);
    return block.name === name && Number(block.getProperties().level) === 0;
  }

  /** Dips an empty bucket into what the crosshair is on, and says whether it came up full. */
  async scoop(name: "water" | "lava", point: Vec3): Promise<boolean> {
    const { bot } = this;
    const full = `${name}_bucket`;
    const before = this.carried(full);
    const [useless] = this.#junk();
    if (bot.inventory.emptySlotCount() === 0 && useless !== undefined) {
      // One bucket out of a stack needs a slot of its own once it is full, or it falls to the ground.
      await this.#throwAway(useless);
    }
    await this.hold("bucket");
    await bot.lookAt(point, true);
    await wait(TICK);
    bot.activateItem();
    for (let left = 10; left > 0; left -= 1) {
      await wait(TICK);
      if (this.carried(full) > before) {
        return true;
      }
    }
    return false;
  }

  /** Empties a bucket against the side of a block the crosshair is on, and waits until it stands in the given place. */
  async pour(name: "water" | "lava", point: Vec3, into: Vec3): Promise<void> {
    const { bot } = this;
    await this.hold(`${name}_bucket`);
    await bot.lookAt(point, true);
    await wait(TICK);
    bot.activateItem();
    for (let left = 20; left > 0; left -= 1) {
      await wait(TICK);
      if (this.block(into).name === name || (name === "water" && this.block(into.offset(0, -1, 0)).name === "obsidian")) {
        return;
      }
    }
    throw new Setback(`the ${name} didn't go into ${into}`);
  }

  /** Fills an empty bucket from water it came upon. */
  async #takeWater(at: Vec3): Promise<void> {
    const middle = at.offset(0.5, 0.5, 0.5);
    if (this.carried("bucket") > 0 && this.carried("water_bucket") === 0 && this.isSource(at, "water") && this.canReach(at) && isClearTo(this.bot, middle)) {
      this.note("dips for water", { at: String(at), isFull: await this.scoop("water", middle) });
    }
  }

  /**
   * Digs until the block is open, also when gravel falls into it. When water or lava is behind it, it is closed again. A
   * player who stands in water already only minds the lava, and one who comes from above what is right below.
   */
  async open(at: Vec3, isFromAbove = false): Promise<void> {
    for (let left = 12; left > 0; left -= 1) {
      if (!this.isSolid(at) || this.isFluid(at)) {
        break;
      }
      if (this.block(at).name === "ice") {
        throw new DeadEnd(`ice at ${at}`, { name: "ice", at });
      }
      await this.dig(at);
      await wait(LOOSE.includes(this.block(at.offset(0, 1, 0)).name) ? 600 : TICK);
    }
    if (this.isSolid(at)) {
      throw new Setback(`the block at ${at} stays closed`);
    }
    const isWet = this.isWet();
    const behind = [at, ...neighbours(at)].filter((next) => !isFromAbove || !next.equals(at.offset(0, -1, 0)));
    const fluid = behind.find((next) => isWet ? this.block(next).name === "lava" : this.isFluid(next));
    if (fluid !== undefined) {
      const { name } = this.block(fluid);
      await this.#takeWater(fluid);
      await this.fill(at);
      throw new DeadEnd(`${name} at ${fluid}`, { name, at: fluid });
    }
  }

  /** One step of a tunnel or a staircase: opens what is in the way, sees to a floor, and goes there. */
  async tunnel(dx: number, dz: number, dy: -1 | 0 | 1): Promise<void> {
    const from = this.feet();
    const isFromWater = this.isWet();
    const to = from.offset(dx, dy, dz);
    const headroom = dy === 1 ? [from.offset(0, 2, 0)] : dy === -1 ? [to.offset(0, 2, 0)] : [];
    for (const at of [...headroom, to.offset(0, 1, 0), to]) {
      await this.open(at);
    }
    const floor = to.offset(0, -1, 0);
    if (LOOSE.includes(this.block(floor).name)) {
      // Over a cave it falls now, and not when the player stands on it.
      await wait(400);
    }
    const landing = dy === -1 ? this.#landingBelow(to) : undefined;
    const hasFloor = landing !== undefined || this.isSolid(floor);
    if (!hasFloor) {
      if (dy === -1 && !neighbours(floor).some((next) => this.isSolid(next))) {
        throw new DeadEnd(`a deep drop at ${to}`, { name: "drop", at: to });
      }
      if (dy === 1 && !neighbours(floor).some((next) => this.isSolid(next))) {
        // In the open a step up needs a block below it to be placed on.
        await this.fill(floor.offset(0, -1, 0));
        await this.stepTo(from, false, CENTRED);
      }
      await this.fill(floor);
    }
    await this.stepTo(landing ?? to, dy === 1, hasFloor ? undefined : CENTRED);
    if (!isFromWater) {
      this.#trail = [...this.#trailTo(from), from];
    }
  }

  /**
   * Walls itself in, so that it can't fall and nothing can shoot it, and puts a block under its feet. The last blocks it keeps
   * for under its feet.
   */
  async rise(): Promise<void> {
    const { bot } = this;
    const feet = this.feet();
    const blocks = FILLERS.reduce((sum, name) => sum + this.carried(name), 0);
    const walls = blocks <= BLOCKS_TO_STAND_ON ? [] : HEADINGS.flatMap((side) => [-1, 0, 1].map((up) => feet.plus(side).offset(0, up, 0)));
    for (let left = 3 * walls.length; left > 0; left -= 1) {
      const gap = walls.find((at) => !this.isSolid(at) && this.block(at).name !== "nether_portal");
      if (gap === undefined) {
        break;
      }
      // It may have leant over the edge for the last one.
      await this.stepTo(feet, false, CENTRED);
      try {
        await this.fill(gap);
      } catch (error) {
        // What flies past keeps a block from being placed for a moment.
        if (!(error instanceof Setback) || error instanceof DeadEnd || !this.canBuild()) {
          throw error;
        }
      }
    }
    const filler = FILLERS.find((name) => this.carried(name) > 0);
    if (filler === undefined) {
      throw new Setback(`nothing to place at ${feet}`);
    }
    await this.stepTo(feet, false, CENTRED);
    await this.hold(filler);
    await bot.lookAt(feet.offset(0.5, 0, 0.5), true);
    bot.setControlState("jump", true);
    try {
      for (let left = 10; left > 0 && bot.entity.position.y < feet.y + 1; left -= 1) {
        await wait(TICK);
      }
      await this.attempt("placing a block underfoot", bot.placeBlock(this.block(feet.offset(0, -1, 0)), new Vec3(0, 1, 0)));
    } finally {
      bot.clearControlStates();
    }
    await this.#land();
  }

  /** Digs down underfoot in a shaft of its own. */
  async sinkTo(height: number): Promise<void> {
    while (this.feet().y > height) {
      await this.dig(this.feet().offset(0, -1, 0));
      await this.#land();
    }
  }

  async #land(): Promise<void> {
    await wait(2 * TICK);
    for (let left = 20; left > 0 && !(this.bot.entity.onGround && this.isSolid(this.feet().offset(0, -1, 0))); left -= 1) {
      await wait(TICK);
    }
  }

  /** One step of a staircase up, by hand when there is no pickaxe left. */
  async climb(dx: number, dz: number): Promise<void> {
    await this.byHand(() => this.tunnel(dx, dz, 1));
  }

  /** Digs by hand while it does something, when there is no pickaxe left. */
  async byHand(doing: () => Promise<void>): Promise<void> {
    const before = this.#digsByHand;
    this.#digsByHand = true;
    try {
      await doing();
    } finally {
      this.#digsByHand = before;
    }
  }

  /** One step of a tunnel to the first of these sides where it works. */
  async tunnelToOneOf(sides: Vec3[], dy: -1 | 0 | 1): Promise<void> {
    let problem: Setback | undefined;
    for (const { x, z } of sides) {
      try {
        return await this.tunnel(x, z, dy);
      } catch (error) {
        if (!(error instanceof Setback) || this.hasDied || error.message === "died") {
          throw error;
        }
        problem = error;
      }
    }
    throw problem!;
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
        // Sneaking keeps it from walking past the block, and from getting down to it.
        bot.setControlState("sneak", near === CENTRED && distance() < 0.6 && bot.entity.position.y < to.y + 0.5);
        bot.setControlState("jump", (isUp || isInWater) && bot.entity.position.y < to.y - 0.1);
        await wait(TICK);
      }
    } finally {
      bot.clearControlStates();
    }
    throw new Setback(`couldn't step to ${to}, is at ${bot.entity.position}`);
  }

  /** Digs its way to something that lies nearby in the rock, until it is picked up or gone from where the player knows it. */
  async #digTo(drop: Entity, isKnown: (drop: Entity) => boolean): Promise<void> {
    for (let left = 8; left > 0; left -= 1) {
      await wait(300);
      if (this.bot.entities[drop.id] === undefined) {
        return;
      }
      if (!isKnown(drop)) {
        throw new Setback("it is out of sight");
      }
      const way = drop.position.floored().minus(this.feet());
      if (way.x === 0 && way.z === 0) {
        return;
      }
      await this.tunnelTowards(drop.position.floored(), Math.sign(way.y) as -1 | 0 | 1);
    }
  }

  /**
   * Goes over what lies nearby. Above ground it goes on foot to what it sees. With the place of a block it dug, it also knows
   * that something fell there, and digs to it. Without names it takes everything.
   */
  async pickUp(names: string[] | undefined, distance: number, dug?: Vec3): Promise<void> {
    const isKnown = (drop: Entity) => seesEntity(this.bot, drop) || (dug !== undefined && drop.position.distanceTo(dug.offset(0.5, 0.5, 0.5)) < 1.5);
    const given = new Set<number>();
    for (let left = 8; left > 0; left -= 1) {
      const drop = this.bot.nearestEntity((entity) => entity.name === "item" && !given.has(entity.id)
        && (names === undefined || names.includes(entity.getDroppedItem()?.name ?? "")) && entity.position.distanceTo(this.bot.entity.position) < distance && isKnown(entity));
      if (drop === null) {
        return;
      }
      given.add(drop.id);
      try {
        if (dug !== undefined) {
          await this.#digTo(drop, isKnown);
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

  /** Whether it sees something lying around a place. */
  seesDropsAt(place: Vec3): boolean {
    return this.bot.nearestEntity((entity) => entity.name === "item" && entity.position.distanceTo(place) < 4 && seesEntity(this.bot, entity)) !== null;
  }

  /** Puts a table or a furnace down, uses it, and takes it along again with what was in it. */
  async withPlaced(name: string, use: (block: Block) => Promise<void>): Promise<void> {
    const at = await this.roomFor();
    await this.place(at, [name]);
    this.#placed += 1;
    try {
      await use(this.block(at));
      await this.#takeAlong(at, name);
    } catch (error) {
      if (error instanceof Setback && !this.hasDied && this.block(at).name === name) {
        await this.#takeAlong(at, name);
      }
      throw error;
    } finally {
      this.#placed -= 1;
    }
  }

  async #takeAlong(at: Vec3, name: string): Promise<void> {
    if (!this.canReach(at)) {
      await this.walkNear(at, 2, 10);
    }
    await this.dig(at);
    await wait(300);
    await this.pickUp([name, "raw_iron", "iron_ingot", ...MEATS, ...COOKED], 5, at);
  }

  async roomFor(): Promise<Vec3> {
    const feet = this.feet();
    const sides = HEADINGS.map((side) => feet.plus(side));
    const ready = (at: Vec3) => !this.isSolid(at) && !this.isFluid(at) && this.isSolid(at.offset(0, -1, 0));
    const free = sides.find(ready);
    if (free !== undefined) {
      return free;
    }
    const wall = sides.find((at) => this.isSolid(at) && !WORKSTATIONS.includes(this.block(at).name));
    if (wall === undefined) {
      throw new Setback("no room to put something down");
    }
    await this.open(wall);
    if (!this.isSolid(wall.offset(0, -1, 0))) {
      await this.fill(wall.offset(0, -1, 0));
    }
    return wall;
  }

  /** Walls itself in and waits until it is well again. */
  async rest(): Promise<void> {
    const { bot } = this;
    this.note("rests", { health: bot.health, food: bot.food });
    await this.#closeIn();
    for (let left = 90; left > 0 && bot.health < 18 && bot.food >= FULL_ENOUGH; left -= 1) {
      await wait(1000);
      await this.lookOut();
    }
    this.note("rested", { health: bot.health });
  }
}
