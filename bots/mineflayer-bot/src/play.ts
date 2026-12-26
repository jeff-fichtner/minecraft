import { setTimeout as wait } from "node:timers/promises";
import { Vec3 } from "vec3";
import { Body, DeadEnd, MEATS, REACH, Setback, type Note } from "./body.ts";
import { LOGS, nextTask, ORES, PLANKS, planksIn, STONE_FOR_THE_TOOLS, stoneIn, stoneTools, type Task } from "./needs.ts";
import { eyes, seenBlocks, sees, seesEntity } from "./sight.ts";
import type { Bot } from "mineflayer";

const IRON = ["iron_ore", "deepslate_iron_ore"];
/** The height with the most iron below the mountains. */
const IRON_HEIGHT = 16;
const HEADINGS = [new Vec3(1, 0, 0), new Vec3(0, 0, 1), new Vec3(-1, 0, 0), new Vec3(0, 0, -1)];
const PREY = ["cow", "pig", "sheep"];
const SMELT_SECONDS = 11;
const SAME_FAILURES = 3;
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

  constructor(bot: Bot, note: Note) {
    this.bot = bot;
    this.#body = new Body(bot, note);
    this.#note = note;
  }

  async play(isOver: () => boolean): Promise<boolean> {
    let last: Task | undefined;
    let failure = "";
    let failures = 0;
    while (!isOver()) {
      const task = nextTask(this.#body.carried);
      if (task !== last) {
        this.#note("task", { task, carries: this.bot.inventory.items().map((item) => `${item.count} ${item.name}`).join(", ") });
        last = task;
      }
      if (task === "done") {
        return true;
      }
      try {
        await this.#body.lookOut();
        await this.#do(task);
      } catch (error) {
        if (!(error instanceof Setback)) {
          throw error;
        }
        this.#note("setback", { task, why: error.message, at: String(this.bot.entity.position.floored()), health: this.bot.health, food: this.bot.food });
        await wait(250);
        failures = error.message === failure ? failures + 1 : 1;
        failure = error.message;
        if (failures === SAME_FAILURES) {
          failures = 0;
          await this.#moveAside();
        }
      }
    }
    return false;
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

  /** What fails here again and again may work one block further. */
  async #moveAside(): Promise<void> {
    this.#turn();
    const { x, z } = HEADINGS[this.#heading]!;
    try {
      await this.#body.tunnel(x, z, 0);
      this.#note("moved aside");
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

  /** Takes some meat along when there are animals in sight, to heal with later. */
  async #hunt(): Promise<void> {
    const body = this.#body;
    const { bot } = this;
    const meat = () => MEATS.reduce((sum, name) => sum + body.carried(name), 0);
    for (let left = 3; left > 0 && meat() < 4; left -= 1) {
      const prey = bot.nearestEntity((entity) => PREY.includes(entity.name ?? "") && entity.position.distanceTo(bot.entity.position) < 24 && seesEntity(bot, entity));
      if (prey === null) {
        return;
      }
      await body.walkNear(prey.position, 2, 12);
      await body.strike(() => bot.entities[prey.id] ?? null, 12);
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

  /** Walks on to where there is something new to see. */
  async #explore(): Promise<void> {
    const { x, z } = this.bot.entity.position;
    const ahead = HEADINGS[this.#heading]!.scaled(48);
    this.#note("explores", { x: Math.round(x), z: Math.round(z) });
    try {
      await this.#body.walkToColumn(x + ahead.x, z + ahead.z, 8, 30);
    } catch (error) {
      if (Math.hypot(this.bot.entity.position.x - x, this.bot.entity.position.z - z) < 20) {
        this.#turn();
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

  async #planks(count: number): Promise<void> {
    const body = this.#body;
    while (PLANKS.reduce((sum, name) => sum + body.carried(name), 0) < count && planksIn(body.carried) >= count) {
      const log = LOGS.find((name) => body.carried(name) > 0)!;
      await this.#craft(log.replace("_log", "_planks"), null);
    }
  }

  async #makeTools(names: string[]): Promise<void> {
    const body = this.#body;
    if (body.carried("crafting_table") === 0) {
      await this.#planks(4);
      await this.#craft("crafting_table", null);
    }
    for (let left = 4; body.carried("stick") < 2 * names.length && planksIn(body.carried) >= 2 && left > 0; left -= 1) {
      await this.#planks(2);
      await this.#craft("stick", null);
    }
    await this.#planks(3);
    await body.withPlaced("crafting_table", async (table) => {
      for (const name of names) {
        await this.#craft(name, table);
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
        await body.pickUp(["raw_iron"], 6, true);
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
    await body.withPlaced("furnace", async (block) => {
      const furnace = await bot.openFurnace(block);
      try {
        const id = (name: string) => bot.registry.itemsByName[name]!.id;
        await furnace.putFuel(id(fuelName), null, fuelName === "coal" ? 1 : Math.min(body.carried(fuelName), Math.ceil(count / 1.5)));
        await furnace.putInput(id("raw_iron"), null, count);
        for (let left = count * SMELT_SECONDS; left > 0 && (furnace.outputItem()?.count ?? 0) < count; left -= 1) {
          await wait(1000);
        }
        if (furnace.outputItem() !== null) {
          await furnace.takeOutput();
        }
      } finally {
        furnace.close();
      }
    });
    this.#note("smelted", { ingots: body.carried("iron_ingot") });
  }
}

