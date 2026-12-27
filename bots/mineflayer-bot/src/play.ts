import { setTimeout as wait } from "node:timers/promises";
import { Vec3 } from "vec3";
import { Body, DeadEnd, HEADINGS, MEATS, Over, REACH, Setback, type Note, WEAK } from "./body.ts";
import { chooseCourse } from "./course.ts";
import type { Lost, Memory } from "./memory.ts";
import {
  canSaw, DIAMONDS, gearToMake, hasNetherRock, ironWanted, LOGS, missingGear, nextTask, OBSIDIAN, ORES, PLANKS, planksIn, STONE_FOR_THE_TOOLS, stoneIn, stoneTools, type Task,
} from "./needs.ts";
import { Portal } from "./portal.ts";
import { eyes, isClearTo, seenBlocks, sees, seesEntity } from "./sight.ts";
import type { Bot, Furnace } from "mineflayer";
import type { Block } from "prismarine-block";

const IRON = ["iron_ore", "deepslate_iron_ore"];
const DIAMOND = ["diamond_ore", "deepslate_diamond_ore"];
const COAL = ["coal_ore", "deepslate_coal_ore"];
/** Enough to smelt all the iron and some meat. */
const COAL_ENOUGH = 10;
/** The height with the most iron below the mountains. */
const IRON_HEIGHT = 16;
/** Near the bottom of the world are the most diamonds, and the lakes of lava too. */
const DIAMOND_HEIGHT = -58;
/** Just above the lakes of lava, which light up the caves over them. */
const LAVA_HEIGHT = -53;
/** So many steps the player goes on before it looks for lava in the distance again. */
const LOOKS_EVERY = 4;
/** So far below the height it looks at the player climbs back up to it. From below the lakes it gets no lava. */
const TOO_DEEP = 8;
const TOO_DEEP_FOR_LAVA = 1;
/** So many steps without water in the rock, and the player goes up to look for it in the open. */
const DRY_STEPS = 40;
const WATER_SIGHT = 48;
const MOST_FURNACES = 3;
const ORES_IN_A_FURNACE = 5;
/** So many steps it goes back when it is shut in. */
const WAY_BACK = 30;
/** How often it sets out for the things it lost in a death. */
const TRIES_FOR_LOST = 3;
/** After so many steps through its own tunnels, a search goes some other way. */
const MOST_OLD_STEPS = 60;
/** So many steps it digs from the last place it knows on the way there. */
const DIGS_FOR_LOST = 16;
/** So close it sees them, or they aren't there any more. */
const PICKS_UP_FROM = 8;
/** To fill the gaps in it. */
const DIRT_FOR_THE_WAY = 12;
/** What makes going back for them worth it. */
const WORTH_FETCHING = ["stone_pickaxe", "iron_pickaxe", "diamond_pickaxe", "raw_iron", "iron_ingot", "diamond", "iron_chestplate", "bucket"];
/** What it walks about for above ground. */
const SURFACE_TASKS: Task[] = ["wood", "water", "flint"];
/** So much wood it takes along whenever it gathers some. */
const PLANKS_TO_GO_ON = 24;
const PREY_SIGHT = 48;
/** So far it walks before it looks around again. */
const LOOK_AHEAD = 48;
/** So far from its own ways it hasn't seen everything yet. */
const NEW_GROUND = 16;
const PREY = ["cow", "pig", "sheep", "chicken", "rabbit"];
/** Meat for the whole trip, and enough to go on when it had to look for some. */
const MEAT_ENOUGH = 8;
const MEAT_TO_GO_ON = 5;
/** So long it looks for something to eat, and so long it then does without. */
const HUNT_MINUTES = 8;
/** So long it looks for animals before it goes below ground for the first time, for without food nothing heals there. */
const PROVISION_MINUTES = 5;
const HUNGRY_MINUTES = 15;
/** A furnace takes 10 seconds for each ore. */
const SMELT_SECONDS = 10;
const SMELT_SPARE_SECONDS = 15;
/** After so many failures without getting away from a place the player moves aside, and climbs every second time. */
const STUCK_FAILURES = 3;
const STUCK_DISTANCE = 2;
/** So many steps without a new place or anything else in its pockets, though none of them failed. More than MOST_OLD_STEPS. */
const IDLE_STEPS = 80;
const CLIMB = 8;
const AFTER_CLICKS = 400;

interface Load {
  name: string;
  count: number;
}

const coalFor = ({ count }: Load) => Math.ceil(count / 8);
const planksFor = ({ count }: Load) => Math.ceil(count / 1.5);
const sum = (loads: Load[], of: (load: Load) => number) => loads.reduce((all, load) => all + of(load), 0);

/** Plays from an empty inventory to the Nether and back. */
export class Player {
  readonly bot: Bot;
  readonly #body: Body;
  readonly #portal: Portal;
  readonly #known: Memory;
  readonly #note: Note;
  #heading = 0;
  readonly #givenUp = new Set<string>();
  #drySteps = 0;
  /** So many steps in a row led to where it has been before. */
  #oldSteps = 0;
  /** Until when it looks for food, while it does, and before when it doesn't start again. */
  #huntsUntil: number | undefined;
  #huntsAgainAt = 0;
  #steps = 0;

  #task: Task | undefined;
  /** Whether the player carried something worth going back for when it was last asked what is next. */
  #hasValuables = false;
  /** Where the player failed last, and how often since it came there. */
  #stuckAt = new Vec3(0, 0, 0);
  #stuck = 0;
  /** What it knew and carried at its last step, and how many steps ago that was already so. */
  #before = "";
  #idleSteps = 0;
  readonly #isOver: () => boolean;

  /** Once `isOver` says so, the player stops at the next thing it does. */
  constructor(bot: Bot, known: Memory, note: Note, isOver: () => boolean) {
    this.bot = bot;
    this.#isOver = isOver;
    this.#known = known;
    this.#body = new Body(bot, known.ways, note, isOver);
    this.#portal = new Portal(bot, this.#body, known, note);
    this.#note = note;
  }

  /** Gives back whether the player is back from the Nether in time, which `isConfirmed` has to say as well. */
  async play(isConfirmed: () => Promise<boolean>): Promise<boolean> {
    const { carried } = this.#body;
    this.#known.home ??= this.#body.feet();
    try {
      while (!this.#isOver()) {
        this.#noteSteps();
        this.#noticeDeath();
        const isInNether = this.bot.game.dimension === "the_nether";
        const task = nextTask({
          carried, isInNether, wasInNether: this.#known.reached.has("Nether"), hasPortal: this.#portal.isBuilt, obsidianPlaced: this.#portal.placed,
        });
        this.#hasValuables = WORTH_FETCHING.some((name) => carried(name) > 0);
        if (task !== this.#task) {
          this.#note("task", { task, carries: this.bot.inventory.items().map((item) => `${item.count} ${item.name}`).join(", ") });
          this.#task = task;
        }
        if (task !== "done") {
          await this.#try(task);
        } else if (await isConfirmed()) {
          return true;
        } else {
          await wait(1000);
        }
      }
    } catch (error) {
      if (!(error instanceof Over)) {
        throw error;
      }
    }
    return false;
  }

  /** Writes down when the player got to each step for the first time. */
  #noteSteps(): void {
    const { carried } = this.#body;
    const { reached } = this.#known;
    const isInNether = this.bot.game.dimension === "the_nether";
    const steps: Record<string, boolean> = {
      "iron pickaxe": carried("iron_pickaxe") > 0,
      "iron gear": missingGear(carried).every(({ name }) => name === "flint_and_steel"),
      "diamonds": carried("diamond") >= DIAMONDS,
      "diamond pickaxe": carried("diamond_pickaxe") > 0,
      "obsidian": carried("obsidian") >= OBSIDIAN,
      "portal": this.#portal.isBuilt,
      "Nether": isInNether,
      "back": reached.has("Nether") && !isInNether && hasNetherRock(carried),
    };
    for (const [step, isReached] of Object.entries(steps)) {
      if (isReached && !reached.has(step)) {
        reached.add(step);
        this.#note("reached", { step });
      }
    }
  }

  /** After a death, what the player carried lies where it died, unless it burnt. */
  #noticeDeath(): void {
    const death = this.#body.takeDeath();
    if (death === undefined) {
      return;
    }
    const isWorthIt = this.#hasValuables && !death.isBurnt;
    this.#known.hasProvided = false;
    this.#known.hasDiedTonight = !this.bot.time.isDay;
    this.#note("died", { at: String(death.at), dimension: death.dimension, isWorthIt });
    if (isWorthIt) {
      this.#known.lost = { at: death.at, dimension: death.dimension, tries: 0 };
    } else if (this.#hasValuables) {
      this.#known.lost = undefined;
    }
  }

  /** Goes back to where it died and picks up what lies there. */
  async #fetchLost(): Promise<void> {
    const body = this.#body;
    const lost = this.#known.lost!;
    lost.tries += 1;
    if (lost.tries > TRIES_FOR_LOST || (lost.dimension !== this.bot.game.dimension && !this.#portal.isBuilt)) {
      this.#note("gives its things up");
      this.#known.lost = undefined;
      return;
    }
    this.#note("goes for its things", { at: String(lost.at) });
    const away = () => body.feet().distanceTo(lost.at);
    const before = away();
    try {
      await this.#goToLost(lost);
    } catch (error) {
      if (!body.hasDied && lost.dimension === this.bot.game.dimension && away() < before - LOOK_AHEAD / 2) {
        // It got nearer, so this one doesn't count.
        lost.tries -= 1;
      }
      throw error;
    }
  }

  async #goToLost(lost: Lost): Promise<void> {
    const body = this.#body;
    if (lost.dimension !== this.bot.game.dimension) {
      return lost.dimension === "the_nether" ? this.#enterNether() : this.#portal.leave();
    }
    if (!this.#isBelowGround()) {
      await body.collectDirt(DIRT_FOR_THE_WAY);
    }
    await body.byHand(async () => {
      await this.#getOntoWayTo(lost.at);
      await body.goTo(body.ways().nearest(lost.at)!);
      // It may have fallen on from the last place it walked in.
      for (let left = DIGS_FOR_LOST; left > 0 && body.feet().distanceTo(lost.at) > 2 && !body.seesDropsAt(lost.at); left -= 1) {
        await this.#digOn(lost.at);
      }
    });
    if (body.feet().distanceTo(lost.at) > PICKS_UP_FROM) {
      throw new Setback("not where its things are");
    }
    await wait(500);
    for (let left = 4; left > 0; left -= 1) {
      await body.pickUp(undefined, 10);
    }
    this.#known.lost = undefined;
    this.#note("has its things back", { carries: this.bot.inventory.items().map((item) => `${item.count} ${item.name}`).join(", ") });
  }

  async #enterNether(): Promise<void> {
    // After a death it isn't on its ways any more.
    await this.#body.byHand(() => this.#getOntoWayTo(this.#known.frame!.stand));
    await this.#portal.enter();
  }

  /** Goes to where its known ways to a place begin, unless it is on them. */
  async #getOntoWayTo(place: Vec3): Promise<void> {
    const entrance = this.#body.ways().entranceTo(place, this.#body.feet());
    if (entrance !== undefined && entrance.distanceTo(this.#body.feet()) > 1) {
      await this.#walkOverTo(entrance);
      await this.#getOnto(entrance);
    }
  }

  /** To a place close by, through the ground where no way leads there. */
  async #getOnto(place: Vec3): Promise<void> {
    if (this.#body.seesPath(place, 0)) {
      return this.#body.walkNear(place, 0, 20);
    }
    for (let left = DIGS_FOR_LOST; left > 0 && !this.#body.feet().equals(place); left -= 1) {
      await this.#digOn(place);
    }
  }

  /** Over land in legs. */
  async #walkOverTo(target: Vec3): Promise<void> {
    const away = () => new Vec3(target.x - this.bot.entity.position.x, 0, target.z - this.bot.entity.position.z);
    for (let left = Math.ceil(away().norm() / LOOK_AHEAD) + 2; left > 0 && away().norm() > PICKS_UP_FROM && this.#body.isOutside(); left -= 1) {
      const leg = away().scaled(Math.min(1, LOOK_AHEAD / away().norm())).plus(this.bot.entity.position);
      await this.#body.walkToColumn(leg.x, leg.z, 4, 30);
    }
  }

  async #try(task: Exclude<Task, "done">): Promise<void> {
    try {
      await this.#body.lookOut();
      await this.#body.wear();
      await this.#body.eatIfNeeded();
      if (this.#known.lost !== undefined) {
        await this.#fetchLost();
      } else if (this.#isOutAtNight(task)) {
        this.#note("waits for the morning");
        await this.#body.shelterUntil(() => this.bot.time.isDay);
        // The night doesn't count as time spent looking for food.
        this.#huntsUntil = undefined;
        this.#huntsAgainAt = 0;
        this.#note("goes on in the morning");
      } else if (this.#wantsToHunt()) {
        await this.#findFood();
      } else {
        await this.#do(task);
      }
    } catch (error) {
      if (!(error instanceof Setback)) {
        throw error;
      }
      const at = this.bot.entity.position.clone();
      this.#note("setback", { task, why: error.message, at: String(at.floored()), health: this.bot.health, food: this.bot.food });
      if (this.#body.hasDied) {
        return this.#body.comeBack();
      }
      if (error instanceof DeadEnd && error.cause !== undefined) {
        this.#rememberFluid(error.cause);
      }
      await wait(250);
      if (at.distanceTo(this.#stuckAt) > STUCK_DISTANCE) {
        this.#stuckAt = at;
        this.#stuck = 0;
      }
      this.#stuck += 1;
      if (this.#stuck % STUCK_FAILURES === 0) {
        await this.#moveAside(this.#stuck % (2 * STUCK_FAILURES) === 0);
      }
    }
  }

  /** Something that goes on and on without an effect is a failure like any other. */
  #mindProgress(): void {
    const now = [this.#task, this.#body.ways().size, ...this.bot.inventory.items().map(({ name, count }) => `${count} ${name}`)].join();
    this.#idleSteps = now === this.#before ? this.#idleSteps + 1 : 0;
    this.#before = now;
    if (this.#idleSteps >= IDLE_STEPS) {
      this.#idleSteps = 0;
      this.#known.blocked.length = 0;
      this.#turn();
      throw new Setback("it gets nowhere");
    }
  }

  async #do(task: Exclude<Task, "done">): Promise<void> {
    this.#mindProgress();
    const body = this.#body;
    const { carried } = body;
    switch (task) {
      case "wood":
        return this.#gatherWood();
      case "wooden pickaxe":
        await this.#hunt();
        return this.#makeTools(["wooden_pickaxe"]);
      case "stone":
        return this.#search(IRON_HEIGHT, () => stoneIn(carried) >= STONE_FOR_THE_TOOLS);
      case "stone tools":
        return this.#makeTools(stoneTools(carried));
      case "iron ore":
        // Until something is due that can be made or smelted of it.
        return this.#search(IRON_HEIGHT, () => this.#nextWithout("iron ore"));
      case "smelt":
        return this.#smelt();
      case "iron pickaxe":
        return this.#makeTools(["iron_pickaxe"]);
      case "iron gear":
        return this.#makeTools(gearToMake(carried));
      case "diamonds":
        return this.#search(DIAMOND_HEIGHT, () => this.#nextWithout("diamonds"));
      case "diamond pickaxe":
        return this.#makeTools(["diamond_pickaxe"]);
      case "flint":
        return this.#getFlint();
      case "water":
        return this.#fetchWater();
      case "obsidian":
        return this.#portal.knowsLava ? this.#portal.makeObsidian() : this.#onward(LAVA_HEIGHT, TOO_DEEP_FOR_LAVA);
      case "portal":
        return this.#portal.build();
      case "into the Nether":
        return this.#enterNether();
      case "look around the Nether":
        return this.#portal.lookAround();
      case "out of the Nether":
        return this.#portal.leave();
    }
  }

  /** Whether it would walk about above ground in the dark, with things on it that it would be a pity to lose, or in a night it died in. */
  #isOutAtNight(task: Task): boolean {
    this.#known.hasDiedTonight &&= !this.bot.time.isDay;
    return this.bot.game.dimension === "overworld" && !this.bot.time.isDay && (this.#hasValuables || this.#known.hasDiedTonight) && this.#body.isOutside() && !this.#body.isWet()
      && (SURFACE_TASKS.includes(task) || this.#wantsToHunt());
  }

  #meat(): number {
    return MEATS.reduce((sum, name) => sum + this.#body.carried(name), 0);
  }

  /** Whether food comes first: once it does, until there is enough of it or it took too long. */
  #wantsToHunt(): boolean {
    const now = Date.now();
    // Its tools are made in a moment, and without them it would dig by hand on the way.
    if (this.bot.game.dimension !== "overworld" || now < this.#huntsAgainAt || this.#task === "stone tools") {
      return false;
    }
    if (this.#huntsUntil === undefined && this.#body.isInNeedOfFood()) {
      this.#huntsUntil = now + HUNT_MINUTES * 60_000;
      this.#note("needs food", { health: this.bot.health, food: this.bot.food });
    }
    if (this.#huntsUntil === undefined && this.#task === "stone" && !this.#known.hasProvided && !this.#isBelowGround()) {
      this.#known.hasProvided = true;
      this.#huntsUntil = now + PROVISION_MINUTES * 60_000;
      this.#note("looks for food for the way", { meat: this.#meat() });
    }
    if (this.#huntsUntil === undefined) {
      return false;
    }
    const isOver = now > this.#huntsUntil;
    if (isOver || this.#meat() >= MEAT_TO_GO_ON) {
      this.#huntsUntil = undefined;
      this.#huntsAgainAt = isOver && this.#body.isInNeedOfFood() ? now + HUNGRY_MINUTES * 60_000 : 0;
      this.#note("goes on from the hunt", { meat: this.#meat(), health: this.bot.health, food: this.bot.food });
      return false;
    }
    return true;
  }

  /** Whether it is down in the rock: well below where it came into the world, and no daylight comes in. */
  #isBelowGround(): boolean {
    return this.#body.feet().y < this.#known.home!.y - TOO_DEEP && this.bot.blockAt(eyes(this.bot))?.skyLight === 0;
  }

  /** Goes back up to where it came into the world, by the way it knows, or by a new staircase when it knows none. */
  async #goHome(): Promise<void> {
    try {
      await this.#body.byHand(() => this.#goUp());
    } catch (error) {
      if (!(error instanceof Setback) || this.#body.canBuild() || this.#body.hasDied || error.message === "died") {
        throw error;
      }
      // Without a single block there is only walking.
      await this.#explore();
    }
  }

  async #goUp(): Promise<void> {
    const body = this.#body;
    const home = this.#known.home!;
    const start = body.ways().nearest(body.feet());
    if (start !== undefined && body.ways().between(start, home) !== undefined) {
      try {
        return await body.goTo(home);
      } catch (error) {
        if (!(error instanceof Setback) || body.hasDied || error.message === "died") {
          throw error;
        }
        // Something is wrong with the way it came. A step up leads out as well.
        this.#note("climbs instead", { why: error.message });
        await body.tunnelToOneOf([0, 1, 3, 2].map((turn) => HEADINGS[(this.#heading + turn) % HEADINGS.length]!), 1);
        return;
      }
    }
    while (body.feet().y < home.y - TOO_DEEP) {
      await this.#onward(home.y);
    }
  }

  /** Goes up to where it came into the world and looks for animals there. */
  async #findFood(): Promise<void> {
    if (this.#isBelowGround()) {
      return this.#goHome();
    }
    const before = this.#meat();
    await this.#huntSome();
    if (this.#meat() === before) {
      await this.#explore();
    }
  }

  /** Whether something else is due by now. */
  #nextWithout(task: Task): boolean {
    return nextTask({ carried: this.#body.carried, isInNether: false, wasInNether: false, hasPortal: false, obsidianPlaced: 0 }) !== task;
  }

  #rememberFluid({ name, at }: { name: string; at: Vec3 }): void {
    if (name === "lava") {
      this.#portal.remember(at);
    } else if (name === "water" && this.#body.isSource(at, "water")) {
      this.#known.water.push({ at, from: this.#body.feet() });
    }
  }

  /** One step towards a place, in the first direction that works, the one that leads there first. */
  async #digOn(target: Vec3): Promise<void> {
    const from = this.#body.feet();
    const sides = HEADINGS.toSorted((one, other) => from.plus(one).distanceTo(target) - from.plus(other).distanceTo(target));
    await this.#body.tunnelToOneOf(sides, Math.sign(target.y - from.y) as -1 | 0 | 1);
  }

  /** What fails here again and again may work one block further, or one block up. */
  async #moveAside(isUp: boolean): Promise<void> {
    this.#turn();
    const { x, z } = HEADINGS[this.#heading]!;
    try {
      if (this.#body.isOnTree() && this.#stuck <= 2 * STUCK_FAILURES) {
        return await this.#body.getDown();
      }
      await (isUp ? this.#body.climb(x, z) : this.#body.tunnel(x, z, 0));
      this.#note("moved aside", { isUp });
    } catch (error) {
      if (!(error instanceof Setback)) {
        throw error;
      }
    }
  }

  #turn(): void {
    this.#heading = (this.#heading + 1) % HEADINGS.length;
  }

  /** Along the coast instead of out to sea. Where it has been on all the land there is, it goes straight on. */
  #turnFromTheSea(): void {
    const isLand = (turn: number) => !this.#body.isSeaAhead(HEADINGS[(this.#heading + turn) % HEADINGS.length]!, LOOK_AHEAD);
    const isNewLand = (turn: number) => isLand(turn) && this.#newness(turn) > NEW_GROUND;
    if (!isLand(0) && [1, 2, 3].some(isNewLand)) {
      this.#turnToNewGround(isNewLand);
    }
  }

  /** How far from all its ways it would come if it turned so often. */
  #newness(turn: number): number {
    const there = this.#body.feet().plus(HEADINGS[(this.#heading + turn) % HEADINGS.length]!.scaled(LOOK_AHEAD));
    return this.#body.ways().nearest(there)?.distanceTo(there) ?? 0;
  }

  /** Turns to where it hasn't been yet: to the side, or back, whichever leads furthest from its own ways. */
  #turnToNewGround(isGood = (_turn: number) => true): void {
    const turn = [1, 3, 2].filter(isGood).toSorted((one, other) => this.#newness(other) - this.#newness(one))[0]!;
    this.#heading = (this.#heading + turn) % HEADINGS.length;
  }

  async #gatherWood(): Promise<void> {
    const body = this.#body;
    await this.#hunt();
    const target = seenBlocks(this.bot, LOGS, 80, 12).find((at) => !this.#givenUp.has(String(at)));
    if (target === undefined && this.#isBelowGround()) {
      this.#note("goes home for wood");
      return this.#goHome();
    }
    if (target === undefined) {
      return this.#explore();
    }
    try {
      await body.walkNear(target, 2, 40);
    } catch (error) {
      this.#givenUp.add(String(target));
      throw error;
    }
    const before = LOGS.reduce((sum, log) => sum + body.carried(log), 0);
    await this.#chop(target);
    await body.pickUp(LOGS, 8);
    if (LOGS.reduce((sum, log) => sum + body.carried(log), 0) === before) {
      this.#givenUp.add(String(target));
    }
    if (planksIn(body.carried) < PLANKS_TO_GO_ON) {
      // One log may do for now, but then it would soon come up here again.
      return this.#gatherWood();
    }
  }

  /** Takes some meat along when there are animals in sight, to heal with later. The plan goes on without it. */
  async #hunt(): Promise<void> {
    try {
      await this.#huntSome();
    } catch (error) {
      if (!(error instanceof Setback)) {
        throw error;
      }
      this.#note("leaves the hunt", { why: error.message });
    }
  }

  async #huntSome(): Promise<void> {
    const body = this.#body;
    const { bot } = this;
    for (let left = 5; left > 0 && this.#meat() < MEAT_ENOUGH; left -= 1) {
      const prey = bot.nearestEntity((entity) => PREY.includes(entity.name ?? "") && !this.#givenUp.has(`animal ${entity.id}`) && entity.position.distanceTo(bot.entity.position) < PREY_SIGHT && seesEntity(bot, entity));
      if (prey === null) {
        return;
      }
      this.#givenUp.add(`animal ${prey.id}`);
      await body.walkNear(prey.position, 2, 20);
      const inSight = () => {
        const entity = bot.entities[prey.id];
        return entity !== undefined && seesEntity(bot, entity) ? entity : null;
      };
      await body.strike(inSight, 12);
      await wait(300);
      await body.pickUp(MEATS, 8);
      this.#note("hunted", { prey: prey.name, meat: this.#meat() });
    }
  }

  /** Takes every log in reach, the lowest first, and steps under the trunk once there is room. */
  async #chop(target: Vec3): Promise<void> {
    const body = this.#body;
    for (let left = 40; left > 0; left -= 1) {
      const logs = seenBlocks(this.bot, LOGS, 6, 30).filter((at) => body.canReach(at)).sort((a, b) => a.y - b.y);
      if (logs[0] !== undefined) {
        await body.dig(logs[0]);
        continue;
      }
      const under = new Vec3(target.x, body.feet().y, target.z);
      const isBeside = body.feet().distanceTo(under) === 1;
      if (!isBeside || body.isSolid(under) || body.isSolid(under.offset(0, 1, 0)) || !body.isSolid(under.offset(0, -1, 0))) {
        return;
      }
      await body.stepTo(under, false);
    }
  }

  /** Walks on to where there is something new to see. Where no way leads on it climbs, or digs down from a ledge. */
  async #explore(): Promise<void> {
    if (this.#body.isUnderOpenWater()) {
      // From the bottom no way leads through the plants.
      await this.#body.surface();
    }
    const { x, z } = this.bot.entity.position;
    this.#turnFromTheSea();
    const ahead = HEADINGS[this.#heading]!.scaled(LOOK_AHEAD);
    this.#note("explores", { x: Math.round(x), z: Math.round(z) });
    this.#portal.lookForLava();
    try {
      await this.#body.walkToColumn(x + ahead.x, z + ahead.z, 8, 30);
    } catch (error) {
      const gone = Math.hypot(this.bot.entity.position.x - x, this.bot.entity.position.z - z);
      if (gone < 20) {
        this.#turnToNewGround();
      }
      if (gone < STUCK_DISTANCE && error instanceof Setback) {
        const ahead = HEADINGS[this.#heading]!;
        const isOnLedge = [1, 0, -1, -2, -3, -4].every((up) => !this.#body.isSolid(this.#body.feet().plus(ahead).offset(0, up, 0)));
        for (let left = CLIMB; left > 0; left -= 1) {
          await (isOnLedge ? this.#body.byHand(() => this.#body.tunnelToOneOf(HEADINGS, -1)) : this.#body.climb(ahead.x, ahead.z));
        }
      }
      throw error;
    }
  }

  async #craft(name: string, table: Parameters<Bot["craft"]>[2] | null): Promise<void> {
    const { bot } = this;
    const recipe = bot.recipesFor(bot.registry.itemsByName[name]!.id, null, 1, table ?? null)[0];
    if (recipe === undefined) {
      throw new Setback(`can't craft ${name}`);
    }
    try {
      await bot.craft(recipe, 1, table ?? undefined);
      // What the server answers to the clicks has to be in before the next ones.
      await wait(AFTER_CLICKS);
    } catch (error) {
      throw new Setback(`crafting ${name}: ${(error as Error).message}`);
    }
  }

  /** Saws until there are so many planks of one kind, if the wood is enough for that. */
  async #planks(count: number): Promise<void> {
    const { carried } = this.#body;
    while (!PLANKS.some((name) => carried(name) >= count)) {
      const log = LOGS.find((name, kind) => carried(name) > 0 && carried(PLANKS[kind]!) + 4 * carried(name) >= count);
      if (log === undefined) {
        return;
      }
      await this.#craft(log.replace("_log", "_planks"), null);
    }
  }

  async #makeTools(names: string[]): Promise<void> {
    const body = this.#body;
    if (body.carried("crafting_table") === 0) {
      await this.#planks(4);
      await this.#craft("crafting_table", null);
    }
    const sticks = names.reduce((sum, name) => sum + (name.endsWith("_pickaxe") ? 2 : name.endsWith("_sword") ? 1 : 0), 0);
    for (let left = 4; body.carried("stick") < sticks && canSaw(body.carried, 2) && left > 0; left -= 1) {
      await this.#planks(2);
      await this.#craft("stick", null);
    }
    if (names.includes("wooden_pickaxe")) {
      await this.#planks(3);
    }
    if (names.includes("shield")) {
      await this.#planks(6);
    }
    // In the rock, room for the table has to be made without the pickaxe that is still to come.
    await body.byHand(() => body.withPlaced("crafting_table", async (table) => {
      for (const name of names) {
        await this.#craft(name, table);
        this.#note("made", { item: name });
      }
    }));
    await body.wear();
  }

  /** The kinds of ore the player takes when it sees them, and what falls from each. */
  #wantedOres(): { blocks: string[]; drops: string[]; distance: number }[] {
    const { carried, canHarvest } = { carried: this.#body.carried, canHarvest: (name: string) => this.#body.canHarvest(name) };
    const needsFlint = carried("flint") + carried("flint_and_steel") + carried("gravel") === 0;
    return [
      ...(canHarvest("diamond_ore") ? [{ blocks: DIAMOND, drops: ["diamond"], distance: 24 }] : []),
      ...(canHarvest("iron_ore") && ironWanted(carried) > 0 ? [{ blocks: IRON, drops: ["raw_iron"], distance: 24 }] : []),
      ...(canHarvest("coal_ore") && carried("coal") < COAL_ENOUGH ? [{ blocks: COAL, drops: ["coal"], distance: 6 }] : []),
      ...(needsFlint ? [{ blocks: ["gravel"], drops: ["gravel", "flint"], distance: 6 }] : []),
    ];
  }

  /** Takes the first ore in sight that it wants, and says whether there was one. */
  async #takeOre(): Promise<boolean> {
    const body = this.#body;
    for (const { blocks, drops, distance } of this.#wantedOres()) {
      const ore = seenBlocks(this.bot, blocks, distance, 5).find((at) => !this.#givenUp.has(String(at)));
      if (ore === undefined) {
        continue;
      }
      this.#note("sees ore", { ore: body.block(ore).name, at: String(ore), from: String(body.feet()) });
      try {
        await this.#getTo(ore);
        try {
          await body.open(ore);
        } finally {
          await wait(400);
          await body.pickUp(drops, 6, ore);
        }
      } catch (error) {
        if (!body.hasDied && (error as Error).message !== "died") {
          this.#givenUp.add(String(ore));
        }
        throw error;
      }
      return true;
    }
    return false;
  }

  /** Goes down to a height and on from there, and takes the ore it sees, until there is enough. */
  async #search(height: number, isEnough: () => boolean): Promise<void> {
    while (!isEnough()) {
      if (!await this.#takeOre()) {
        await this.#onward(height);
      }
    }
  }

  /** One step of a staircase to a height, or of a tunnel there. */
  async #onward(height: number, tooDeep = TOO_DEEP): Promise<void> {
    const body = this.#body;
    const { y } = body.feet();
    const wanted = y > height ? -1 : y < height - tooDeep ? 1 : 0;
    this.#mindProgress();
    await body.lookOut();
    await body.tidy();
    this.#steps += 1;
    if (this.#steps % LOOKS_EVERY === 0) {
      this.#portal.lookForLava();
    }
    if (body.isWet()) {
      return this.#explore();
    }
    if (body.isOnTree()) {
      return body.getDown();
    }
    await body.eatIfNeeded();
    if (this.bot.health <= WEAK && this.bot.food >= 18) {
      await body.rest();
    }
    const course = chooseCourse(body.feet(), HEADINGS, this.#heading, wanted, this.#known.blocked);
    if (course === undefined) {
      return this.#getAway();
    }
    this.#heading = course.heading;
    if (course.dy === 1 && wanted !== 1 && body.isOutside()) {
      // Round a drop above ground leads a way on foot, and not stairs into the sky.
      return this.#explore();
    }
    const { x, z } = HEADINGS[course.heading]!;
    const next = body.feet().offset(x, course.dy, z);
    this.#oldSteps = body.ways().nearest(next)?.equals(next) === true ? this.#oldSteps + 1 : 0;
    if (this.#oldSteps > MOST_OLD_STEPS) {
      // What is in the way on all sides may be less than it thinks.
      this.#note("sees nothing new here");
      this.#oldSteps = 0;
      this.#known.blocked.length = 0;
      this.#turn();
      return;
    }
    try {
      await body.tunnel(x, z, course.dy);
    } catch (error) {
      if (error instanceof Setback && !body.hasDied && error.message !== "died") {
        const cause = error instanceof DeadEnd ? error.cause : undefined;
        this.#known.blocked.push(cause?.at ?? body.feet().offset(x, course.dy, z));
      }
      throw error;
    }
  }

  /** Where every way on is blocked, goes back the way it came, far enough to see other ways. */
  async #getAway(): Promise<void> {
    const body = this.#body;
    if (body.isOutside()) {
      this.#known.blocked.length = 0;
      return this.#explore();
    }
    const here = body.feet();
    const way = body.ways().between(body.ways().nearest(here)!, this.#known.home!);
    this.#note("is shut in", { at: String(here), wayBack: way?.length });
    this.#turn();
    if (way !== undefined && way.length > WAY_BACK) {
      return body.goTo(way[WAY_BACK]!);
    }
    // Something that is in the way may be gone, or have been a mistake.
    this.#known.blocked.length = 0;
  }

  /** Tunnels towards a block until the player can reach and see it. */
  async #getTo(target: Vec3): Promise<void> {
    const body = this.#body;
    for (let left = 40; left > 0; left -= 1) {
      if (target.equals(body.feet().offset(0, -1, 0))) {
        // Nobody digs out the floor under their own feet.
        await this.#digOn(body.feet().plus(HEADINGS[this.#heading]!));
      }
      if (eyes(this.bot).distanceTo(target.offset(0.5, 0.5, 0.5)) <= REACH && sees(this.bot, target)) {
        return;
      }
      const up = target.y - body.feet().y;
      await body.tunnelTowards(target, up < 0 ? -1 : up > 2 ? 1 : 0);
    }
    throw new Setback(`didn't get to ${target}`);
  }

  /** Smelts all the iron and cooks the meat, in several furnaces at a time when there is much of it. */
  async #smelt(): Promise<void> {
    const body = this.#body;
    const { carried } = body;
    const ores = carried("raw_iron");
    const meat = MEATS.find((name) => carried(name) > 0);
    const forOres = Math.min(MOST_FURNACES, Math.ceil(ores / ORES_IN_A_FURNACE));
    const missing = forOres + (meat === undefined ? 0 : 1) - carried("furnace");
    if (missing > 0 && stoneIn(carried) >= 8 && (carried("crafting_table") > 0 || canSaw(carried, 4))) {
      await this.#makeTools(Array.from({ length: Math.min(missing, Math.floor(stoneIn(carried) / 8)) }, () => "furnace"));
    }
    if (carried("furnace") === 0) {
      return this.#search(IRON_HEIGHT, () => stoneIn(carried) >= 8);
    }
    const count = Math.min(forOres, carried("furnace"));
    const loads = Array.from({ length: count }, (_, i) => ({ name: "raw_iron", count: Math.floor(ores / count) + (i < ores % count ? 1 : 0) }));
    if (meat !== undefined && carried("furnace") > count) {
      loads.push({ name: meat, count: carried(meat) });
    }
    if (carried("coal") < sum(loads, coalFor)) {
      await this.#planks(canSaw(carried, sum(loads, planksFor)) ? sum(loads, planksFor) : 2);
    }
    await this.#smeltLoads(loads);
    this.#note("smelted", { ingots: carried("iron_ingot") });
  }

  /** Puts down a furnace for each load, one after the other, waits, empties them all, and takes them along again. */
  async #smeltLoads([load, ...others]: Load[], burning: { load: Load; block: Block }[] = []): Promise<void> {
    if (load === undefined) {
      return this.#emptyFurnaces(burning);
    }
    const fuel = await this.#fuelFor(load);
    if (fuel === undefined) {
      if (burning.length === 0) {
        throw new Setback("nothing to burn");
      }
      return this.#emptyFurnaces(burning);
    }
    const id = (name: string) => this.bot.registry.itemsByName[name]!.id;
    await this.#body.withPlaced("furnace", async (block) => {
      await this.#atFurnace(block, async (furnace) => {
        await furnace.putFuel(id(fuel.name), null, fuel.count);
        await furnace.putInput(id(load.name), null, load.count);
      });
      await this.#smeltLoads(others, [...burning, { load, block }]);
    });
  }

  async #emptyFurnaces(burning: { load: Load; block: Block }[]): Promise<void> {
    for (let left = Math.max(...burning.map(({ load }) => load.count)) * SMELT_SECONDS; left > 0; left -= 1) {
      await wait(1000);
      await this.#body.lookOut();
    }
    for (const { load, block } of burning) {
      await this.#atFurnace(block, async (furnace) => {
        for (let left = SMELT_SPARE_SECONDS; left > 0 && (furnace.outputItem()?.count ?? 0) < load.count; left -= 1) {
          await wait(1000);
        }
        if (furnace.outputItem() !== null) {
          await furnace.takeOutput();
        }
      });
    }
  }

  /** Coal for a load, or else planks, as far as they go. */
  async #fuelFor(load: Load): Promise<Load | undefined> {
    const { carried } = this.#body;
    const coal = coalFor(load);
    if (carried("coal") >= coal) {
      return { name: "coal", count: coal };
    }
    const wanted = planksFor(load);
    await this.#planks(canSaw(carried, wanted) ? wanted : 2);
    const name = PLANKS.toSorted((one, other) => carried(other) - carried(one))[0]!;
    if (carried(name) < 2 && carried("coal") > 0) {
      return { name: "coal", count: carried("coal") };
    }
    return carried(name) < 2 ? undefined : { name, count: Math.min(wanted, carried(name)) };
  }

  /** Digs gravel, the same again and again, until there is a flint in it. */
  async #getFlint(): Promise<void> {
    const body = this.#body;
    if (body.carried("gravel") === 0) {
      return this.#search(Math.max(DIAMOND_HEIGHT, body.feet().y), () => body.carried("gravel") + body.carried("flint") > 0);
    }
    const at = await body.roomFor();
    while (body.carried("flint") === 0 && body.carried("gravel") > 0) {
      await body.place(at, ["gravel"]);
      await body.dig(at);
      await wait(300);
      await body.pickUp(["gravel", "flint"], 5, at);
    }
    this.#note("dug gravel", { flint: body.carried("flint") });
  }

  /** Fills a bucket: from water in sight, or where it came upon some, or else from what it finds further on. */
  async #fetchWater(): Promise<void> {
    const body = this.#body;
    const isNew = (at: Vec3) => !this.#givenUp.has(String(at));
    const seen = seenBlocks(this.bot, ["water"], WATER_SIGHT, 10).filter((at) => body.isSource(at, "water")).find(isNew);
    if (seen !== undefined) {
      this.#givenUp.add(String(seen));
      this.#note("goes to water", { at: String(seen) });
      const middle = seen.offset(0.5, 0.5, 0.5);
      if (!body.canReach(seen) || !isClearTo(this.bot, middle)) {
        await body.walkNear(seen, 2, 40);
      }
      await body.scoop("water", middle);
      return;
    }
    const here = body.feet();
    const place = this.#known.water.toSorted((one, other) => one.from.distanceTo(here) - other.from.distanceTo(here))[0];
    if (place !== undefined) {
      this.#note("goes back to water", { at: String(place.at), from: String(place.from) });
      const attempt = `water ${place.at}`;
      if (this.#givenUp.has(attempt)) {
        this.#known.water = this.#known.water.filter((other) => other !== place);
      }
      this.#givenUp.add(attempt);
      await body.goTo(place.from);
      for (let left = 4; left > 0 && body.carried("water_bucket") === 0; left -= 1) {
        await body.tunnelTowards(place.at, Math.sign(place.at.y - body.feet().y) as -1 | 0 | 1);
      }
      return;
    }
    if (!this.#isBelowGround()) {
      return this.#explore();
    }
    this.#drySteps += 1;
    if (this.#drySteps < DRY_STEPS) {
      return this.#onward(DIAMOND_HEIGHT);
    }
    this.#note("goes up for water");
    return this.#goHome();
  }

  async #atFurnace(block: Block, use: (furnace: Furnace) => Promise<void>): Promise<void> {
    const body = this.#body;
    if (!body.canReach(block.position)) {
      await body.walkNear(block.position, 2, 10);
    }
    const furnace = await body.attempt("opening the furnace", this.bot.openFurnace(block));
    try {
      await body.attempt("using the furnace", use(furnace));
    } finally {
      furnace.close();
      // As with crafting: before the next clicks the server has to have answered these.
      await wait(AFTER_CLICKS);
    }
  }
}
