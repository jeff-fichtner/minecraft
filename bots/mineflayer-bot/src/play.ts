import { setTimeout as wait } from "node:timers/promises";
import { Vec3 } from "vec3";
import { Body, DeadEnd, MEATS, Over, REACH, Setback, type Note } from "./body.ts";
import { canSaw, LOGS, nextTask, ORES, PLANKS, STONE_FOR_THE_TOOLS, stoneIn, stoneTools, type Task } from "./needs.ts";
import { eyes, seenBlocks, sees, seesEntity } from "./sight.ts";
import type { Bot, Furnace } from "mineflayer";
import type { Block } from "prismarine-block";

const IRON = ["iron_ore", "deepslate_iron_ore"];
/** The height with the most iron below the mountains. */
const IRON_HEIGHT = 16;
const HEADINGS = [new Vec3(1, 0, 0), new Vec3(0, 0, 1), new Vec3(-1, 0, 0), new Vec3(0, 0, -1)];
const PREY = ["cow", "pig", "sheep"];
/** A furnace takes 10 seconds for each ore. */
const SMELT_SECONDS = 10;
const SMELT_SPARE_SECONDS = 15;
/** After so many failures without getting away from a place the player moves aside, and climbs every second time. */
const STUCK_FAILURES = 3;
const STUCK_DISTANCE = 2;
const CLIMB = 8;
const AFTER_CLICKS = 400;

/** Plays from an empty inventory to an iron pickaxe. */
export class Player {
  readonly bot: Bot;
  readonly #body: Body;
  readonly #note: Note;
  #heading = 0;
  readonly #givenUp = new Set<string>();
  /** How many steps to go on level ground before going down again. */
  #detour = 0;
  #deadEnds = 0;
  #failures = 0;

  #task: Task | undefined;
  /** Where the player failed last, and how often since it came there. */
  #stuckAt = new Vec3(0, 0, 0);
  #stuck = 0;
  /** Whether it made the iron pickaxe before the game was over. */
  #isMadeInTime = false;
  readonly #isOver: () => boolean;

  /** Once `isOver` says so, the player stops at the next thing it does. */
  constructor(bot: Bot, note: Note, isOver: () => boolean) {
    this.bot = bot;
    this.#isOver = isOver;
    this.#body = new Body(bot, note, isOver);
    this.#note = note;
  }

  /** Gives back whether there is an iron pickaxe made in time, which `isConfirmed` has to say as well. */
  async play(isConfirmed: () => Promise<boolean>): Promise<boolean> {
    try {
      while (!this.#isOver()) {
        const task = nextTask(this.#body.carried);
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
    return this.#isMadeInTime && await isConfirmed();
  }

  async #try(task: Exclude<Task, "done">): Promise<void> {
    try {
      await this.#body.lookOut();
      await this.#do(task);
    } catch (error) {
      if (!(error instanceof Setback)) {
        throw error;
      }
      const at = this.bot.entity.position.clone();
      this.#note("setback", { task, why: error.message, at: String(at.floored()), health: this.bot.health, food: this.bot.food });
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

  async #do(task: Exclude<Task, "done">): Promise<void> {
    const body = this.#body;
    const { carried } = body;
    switch (task) {
      case "wood":
        return this.#gatherWood();
      case "wooden pickaxe":
        await this.#hunt();
        return this.#makeTools(["wooden_pickaxe"]);
      case "stone":
        return this.#goDown(() => stoneIn(carried) >= STONE_FOR_THE_TOOLS);
      case "stone tools":
        return this.#makeTools(stoneTools(carried));
      case "iron ore":
        return this.#mineIron();
      case "smelt":
        return this.#smelt();
      case "iron pickaxe":
        return this.#makeTools(["iron_pickaxe"]);
    }
  }

  /** What fails here again and again may work one block further, or one block up. */
  async #moveAside(isUp: boolean): Promise<void> {
    this.#turn();
    const { x, z } = HEADINGS[this.#heading]!;
    try {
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

  async #gatherWood(): Promise<void> {
    const body = this.#body;
    const target = seenBlocks(this.bot, LOGS, 80, 12).find((at) => !this.#givenUp.has(String(at)));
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
    const meat = () => MEATS.reduce((sum, name) => sum + body.carried(name), 0);
    for (let left = 3; left > 0 && meat() < 4; left -= 1) {
      const prey = bot.nearestEntity((entity) => PREY.includes(entity.name ?? "") && entity.position.distanceTo(bot.entity.position) < 24 && seesEntity(bot, entity));
      if (prey === null) {
        return;
      }
      await body.walkNear(prey.position, 2, 12);
      const inSight = () => {
        const entity = bot.entities[prey.id];
        return entity !== undefined && seesEntity(bot, entity) ? entity : null;
      };
      await body.strike(inSight, 12);
      await wait(300);
      await body.pickUp(MEATS, 8);
      this.#note("hunted", { prey: prey.name, meat: meat() });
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

  /** Walks on to where there is something new to see. Where no way leads on, it climbs. */
  async #explore(): Promise<void> {
    const { x, z } = this.bot.entity.position;
    const ahead = HEADINGS[this.#heading]!.scaled(48);
    this.#note("explores", { x: Math.round(x), z: Math.round(z) });
    try {
      await this.#body.walkToColumn(x + ahead.x, z + ahead.z, 8, 30);
    } catch (error) {
      const gone = Math.hypot(this.bot.entity.position.x - x, this.bot.entity.position.z - z);
      if (gone < 20) {
        this.#turn();
      }
      if (gone < STUCK_DISTANCE && error instanceof Setback) {
        const { x: dx, z: dz } = HEADINGS[this.#heading]!;
        for (let left = CLIMB; left > 0; left -= 1) {
          await this.#body.climb(dx, dz);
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
    for (let left = 4; body.carried("stick") < 2 * names.length && canSaw(body.carried, 2) && left > 0; left -= 1) {
      await this.#planks(2);
      await this.#craft("stick", null);
    }
    await this.#planks(3);
    await body.withPlaced("crafting_table", async (table) => {
      for (const name of names) {
        await this.#craft(name, table);
        this.#isMadeInTime ||= name === "iron_pickaxe" && !this.#isOver();
        this.#note("made", { item: name });
      }
    });
  }

  async #goDown(isEnough: () => boolean): Promise<void> {
    while (!isEnough()) {
      const height = this.#body.feet().y;
      await this.#onward(height > IRON_HEIGHT ? -1 : 0);
    }
  }

  async #onward(dy: -1 | 0): Promise<void> {
    const body = this.#body;
    await body.lookOut();
    if (body.isWet()) {
      return this.#explore();
    }
    if (this.bot.health <= 14) {
      await body.eat();
    }
    if (this.bot.health <= 9 && this.bot.food >= 18) {
      await body.rest();
    }
    const { x, z } = HEADINGS[this.#heading]!;
    try {
      await body.tunnel(x, z, this.#detour > 0 ? 0 : dy);
      this.#detour = Math.max(0, this.#detour - 1);
      this.#failures = 0;
    } catch (error) {
      this.#turn();
      if (error instanceof DeadEnd) {
        // Around it, and further around each time.
        this.#deadEnds += 1;
        this.#detour = Math.min(6 * this.#deadEnds, 30);
        await body.goBack(3);
      }
      this.#failures += 1;
      if (this.#failures >= HEADINGS.length) {
        this.#failures = 0;
        this.#note("goes back");
        await body.goBack(10);
      }
      throw error;
    }
  }

  async #mineIron(): Promise<void> {
    const body = this.#body;
    while (body.carried("raw_iron") + body.carried("iron_ingot") < ORES) {
      const ore = seenBlocks(this.bot, IRON, 24, 5).find((at) => !this.#givenUp.has(String(at)));
      if (ore === undefined) {
        await this.#onward(body.feet().y > IRON_HEIGHT ? -1 : 0);
        continue;
      }
      this.#note("sees iron", { at: String(ore), from: String(body.feet()) });
      try {
        await this.#getTo(ore);
        await body.dig(ore);
        await wait(400);
        await body.pickUp(["raw_iron"], 6, ore);
      } catch (error) {
        if ((error as Error).message !== "died") {
          this.#givenUp.add(String(ore));
        }
        throw error;
      }
    }
  }

  /** Tunnels towards a block until the player can reach and see it. */
  async #getTo(target: Vec3): Promise<void> {
    const body = this.#body;
    for (let left = 40; left > 0; left -= 1) {
      if (eyes(this.bot).distanceTo(target.offset(0.5, 0.5, 0.5)) <= REACH && sees(this.bot, target)) {
        return;
      }
      const up = target.y - body.feet().y;
      await body.tunnelTowards(target, up < 0 ? -1 : up > 2 ? 1 : 0);
    }
    throw new Setback(`didn't get to ${target}`);
  }

  async #smelt(): Promise<void> {
    const body = this.#body;
    const { bot } = this;
    if (body.carried("furnace") === 0) {
      if (stoneIn(body.carried) < 8) {
        return this.#goDown(() => stoneIn(body.carried) >= 8);
      }
      return this.#makeTools(["furnace"]);
    }
    const count = body.carried("raw_iron");
    const fuel = body.carried("coal") > 0 ? "coal" : undefined;
    if (fuel === undefined) {
      await this.#planks(2);
    }
    const fuelName = fuel ?? PLANKS.find((name) => body.carried(name) >= 2);
    if (fuelName === undefined) {
      throw new Setback("nothing to burn");
    }
    const id = (name: string) => bot.registry.itemsByName[name]!.id;
    await body.withPlaced("furnace", async (block) => {
      const planks = Math.min(body.carried(fuelName), Math.ceil(count / 1.5));
      await this.#atFurnace(block, async (furnace) => {
        await furnace.putFuel(id(fuelName), null, fuelName === "coal" ? 1 : planks);
        await furnace.putInput(id("raw_iron"), null, count);
      });
      for (let left = count * SMELT_SECONDS; left > 0; left -= 1) {
        await wait(1000);
        await body.lookOut();
      }
      await this.#atFurnace(block, async (furnace) => {
        for (let left = SMELT_SPARE_SECONDS; left > 0 && (furnace.outputItem()?.count ?? 0) < count; left -= 1) {
          await wait(1000);
        }
        if (furnace.outputItem() !== null) {
          await furnace.takeOutput();
        }
      });
    });
    this.#note("smelted", { ingots: body.carried("iron_ingot") });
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
    }
  }
}
