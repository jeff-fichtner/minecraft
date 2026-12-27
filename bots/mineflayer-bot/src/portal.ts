import { setTimeout as wait } from "node:timers/promises";
import type { Bot } from "mineflayer";
import { Vec3 } from "vec3";
import { type Body, CENTRED, DeadEnd, HEADINGS, type Note, Setback } from "./body.ts";
import type { Frame, Memory, Mould, Rim, Seen } from "./memory.ts";
import { hasNetherRock, NETHER_ROCK } from "./needs.ts";
import { isClearTo, seenBlocks, seesEntity } from "./sight.ts";

const DOWN = new Vec3(0, -1, 0);
const UP = new Vec3(0, 1, 0);
const LAVA_SIGHT = 32;
/** Two lava blocks this close to each other belong to the same place. */
const ONE_PLACE = 6;
/** How far out over the lava the player builds its way, looking for more to dip up. */
const FURTHEST_OUT = 12;
/** So far from the lava the water poured on the mould doesn't get to it before it is dipped up again. */
const MOULD_DISTANCE = 4;
/** So far from the mould there is solid rock for the frame. */
const FRAME_DISTANCE = 4;
const HEIGHT = 3;
const TRIES = 4;
/** Steps it goes back when it comes upon lava on its way up to it. */
const RUN_UP = 6;
/** A portal takes a player who stands in it for 4 seconds. */
const PORTAL_SECONDS = 12;
const NETHER_GROUND = [...NETHER_ROCK, "crimson_nylium", "warped_nylium"];

/** The blocks that have to be obsidian, in the order they are placed, by where the player stands for each. */
function frameBlocks({ inside, along }: Frame): { from: Vec3; at: Vec3 }[] {
  const far = inside.plus(along);
  const side = (from: Vec3, out: Vec3) => Array.from({ length: HEIGHT }, (_, up) => ({ from, at: from.plus(out).offset(0, up, 0) }));
  return [
    { from: far, at: inside.plus(DOWN) },
    ...side(far, along),
    { from: far, at: far.offset(0, HEIGHT, 0) },
    { from: inside, at: far.plus(DOWN) },
    ...side(inside, along.scaled(-1)),
    { from: inside, at: inside.offset(0, HEIGHT, 0) },
  ];
}

/** Along which of the four directions the player gets nearest to a place. */
function ahead(from: Vec3, to: Vec3): Vec3 {
  const { x, z } = to.minus(from);
  return Math.abs(x) >= Math.abs(z) ? new Vec3(Math.sign(x) || 1, 0, 0) : new Vec3(0, 0, Math.sign(z));
}

/** Makes obsidian from lava and water, builds a portal of it, and goes to the Nether and back. */
export class Portal {
  readonly #bot: Bot;
  readonly #body: Body;
  readonly #note: Note;
  readonly #known: Memory;
  #failures = 0;

  constructor(bot: Bot, body: Body, known: Memory, note: Note) {
    this.#bot = bot;
    this.#body = body;
    this.#known = known;
    this.#note = note;
  }

  /** Whether there is a portal the player made. */
  get isBuilt(): boolean {
    return this.#known.isLit;
  }

  /** How many blocks of obsidian the player has placed in a frame that isn't finished. */
  get placed(): number {
    return this.#known.frame === undefined || this.#isInNether ? 0 : frameBlocks(this.#known.frame).filter(({ at }) => this.#isObsidian(at)).length;
  }

  get #isInNether(): boolean {
    return this.#bot.game.dimension === "the_nether";
  }

  #isObsidian(at: Vec3): boolean {
    return this.#bot.blockAt(at)?.name === "obsidian";
  }

  /** Looks for lava, to come back for it when there is a use for it. */
  lookForLava(): void {
    seenBlocks(this.#bot, ["lava"], LAVA_SIGHT, 3).filter((at) => this.#body.isSource(at, "lava")).forEach((at) => this.remember(at));
  }

  remember(at: Vec3): void {
    if (![...this.#known.emptied, ...this.#known.lava.map((place) => place.at)].some((other) => other.distanceTo(at) < ONE_PLACE)) {
      this.#known.lava.push({ at, from: this.#body.feet() });
      this.#note("sees lava", { at: String(at), from: String(this.#body.feet()) });
    }
  }

  /** Whether the player knows where to get lava. */
  get knowsLava(): boolean {
    return this.#known.rim !== undefined || this.#known.lava.length > 0;
  }

  /** One block of obsidian, from the nearest lava the player knows of. Lava that can't be got at is left alone. */
  async makeObsidian(): Promise<void> {
    const here = this.#body.feet();
    const place = this.#known.lava.toSorted((one, other) => one.from.distanceTo(here) - other.from.distanceTo(here))[0];
    try {
      this.#known.rim ??= await this.#goToRim(place!);
      this.#known.mould ??= await this.#digMould(this.#known.rim);
      if (this.#body.carried("lava_bucket") === 0) {
        await this.#dipLava(this.#known.rim);
      }
      await this.#cast(this.#known.mould);
      this.#failures = 0;
    } catch (error) {
      if (error instanceof Setback && !this.#body.hasDied && error.message !== "died") {
        this.#failures += 1;
        const isForNow = error instanceof DeadEnd && ["shooter", "flood"].includes(error.cause?.name ?? "");
        if (this.#failures >= TRIES || (error instanceof DeadEnd && !isForNow)) {
          this.#leaveLava(place);
        }
      }
      throw error;
    }
  }

  #leaveLava(place: Seen | undefined): void {
    this.#note("leaves this lava");
    this.#known.emptied.push(...[place?.at, this.#known.rim?.stand].filter((at) => at !== undefined));
    this.#known.lava = this.#known.lava.filter((other) => other !== place);
    this.#known.rim = undefined;
    this.#known.mould = undefined;
    this.#failures = 0;
  }

  /**
   * Goes to where the lava is one step ahead and one block down, so that none of it flows towards the player. Two blocks down it
   * is in reach as well, and there is no way further down where all below is lava.
   */
  async #goToRim(place: Seen): Promise<Rim> {
    const body = this.#body;
    this.#note("goes to lava", { at: String(place.at), from: String(place.from) });
    await body.goTo(place.from);
    let { at } = place;
    for (let left = 8; left > 0; left -= 1) {
      try {
        return await this.#approach(at);
      } catch (error) {
        const fluid = error instanceof DeadEnd ? error.cause : undefined;
        if (fluid?.name !== "lava" || (fluid.at.y <= at.y && body.feet().y > at.y)) {
          throw error;
        }
        // The lava may stand higher than what was seen of it. From further off the player comes up beside it.
        await this.#backOff(RUN_UP, ahead(body.feet(), at).scaled(-1));
        at = fluid.at.y > at.y ? fluid.at : at;
      }
    }
    throw new DeadEnd(`the lava at ${at} goes up too far`);
  }

  async #approach(lava: Vec3): Promise<Rim> {
    const body = this.#body;
    const height = lava.y + 1;
    const wayTo = () => lava.minus(body.feet());
    const back = ahead(body.feet(), lava).scaled(-1);
    while (body.feet().y !== height) {
      const steps = Math.abs(body.feet().y - height);
      const isFar = Math.abs(wayTo().x) + Math.abs(wayTo().z) > steps + 2;
      const side = isFar ? ahead(body.feet(), lava) : back;
      if (body.feet().y === height + 1) {
        const next = body.feet().plus(side);
        for (const at of [next.plus(UP), next, next.plus(DOWN)]) {
          await body.open(at, true);
        }
        if (body.block(next.offset(0, -2, 0)).name === "lava") {
          return { stand: body.feet(), ahead: side, isDeep: true };
        }
      }
      await body.tunnel(side.x, side.z, body.feet().y < height ? 1 : -1);
    }
    for (let left = 2 * LAVA_SIGHT; left > 0; left -= 1) {
      const step = ahead(body.feet(), lava);
      const next = body.feet().plus(step);
      await body.open(next.plus(UP), true);
      await body.open(next, true);
      if (body.block(next.plus(DOWN)).name === "lava") {
        return { stand: body.feet(), ahead: step, isDeep: false };
      }
      await body.tunnel(step.x, step.z, 0);
    }
    throw new DeadEnd(`didn't get to the lava at ${lava}`);
  }

  /** Goes back so many steps, and digs on that way where its tunnel is shorter. */
  async #backOff(steps: number, side: Vec3): Promise<void> {
    for (let gone = await this.#body.goBack(steps); gone < steps; gone += 1) {
      await this.#body.tunnel(side.x, side.z, 0);
    }
  }

  async #digMould(rim: Rim): Promise<Mould> {
    const body = this.#body;
    const { x, z } = rim.ahead.scaled(-1);
    await this.#backOff(MOULD_DISTANCE, new Vec3(x, 0, z));
    for (let left = TRIES; left > 0; left -= 1) {
      for (const side of [new Vec3(z, 0, x), new Vec3(-z, 0, -x)]) {
        const mould = { stand: body.feet(), side };
        try {
          await this.#shape(mould);
          return mould;
        } catch (error) {
          if (!(error instanceof Setback) || body.hasDied || error.message === "died") {
            throw error;
          }
          this.#note("no mould here", { why: error.message });
        }
      }
      await body.tunnel(x, z, 0);
    }
    throw new DeadEnd("no room for a mould");
  }

  /** Opens the niche and the hole, and closes every side of them but the one the player stands at. */
  async #shape({ stand, side }: Mould): Promise<void> {
    const body = this.#body;
    const niche = stand.plus(side);
    const hole = niche.plus(DOWN);
    await body.stepTo(stand, false, CENTRED);
    for (const at of [niche.plus(UP), niche, hole]) {
      await body.open(at);
    }
    const walls = [side, new Vec3(side.z, 0, side.x), new Vec3(-side.z, 0, -side.x)];
    for (const at of [hole.plus(DOWN), ...walls.map((wall) => hole.plus(wall)), hole.minus(side), ...walls.map((wall) => niche.plus(wall))]) {
      if (!body.isSolid(at)) {
        await body.fill(at);
      }
    }
  }

  /** Fills a bucket with lava, further and further out over it when what is near the rim is used up. */
  async #dipLava(rim: Rim): Promise<void> {
    const body = this.#body;
    await body.goTo(rim.stand);
    await body.stepTo(rim.stand, false, CENTRED);
    for (let left = FURTHEST_OUT; left > 0; left -= 1) {
      if (await this.#dipHere(rim)) {
        return;
      }
      const next = rim.stand.plus(rim.ahead);
      await body.open(next.plus(UP), true);
      await body.open(next, true);
      if (rim.isDeep) {
        await body.open(next.plus(DOWN), true);
        if (await this.#dipHere(rim)) {
          return;
        }
      }
      if (!body.isSolid(next.plus(DOWN))) {
        await body.fill(next.plus(DOWN));
      }
      await body.stepTo(next, false, CENTRED);
      rim.stand = next;
    }
    throw new DeadEnd("no more lava here");
  }

  async #dipHere({ stand, ahead }: Rim): Promise<boolean> {
    const body = this.#body;
    const seen = seenBlocks(this.#bot, ["lava"], 6, 12).filter((at) => body.isSource(at, "lava") && at.y < stand.y).map((at) => at.offset(0.5, 0.7, 0.5));
    const points = seen.filter((point) => isClearTo(this.#bot, point) && point.distanceTo(stand.offset(0.5, 1.62, 0.5)) < 4.4).slice(0, 3);
    // Under lava that flows there may be some that stands. A player finds out by dipping into it.
    const front = stand.plus(ahead).plus(DOWN);
    const isFlowing = body.block(front).name === "lava" && !body.isSource(front, "lava");
    const blind = isFlowing ? [front.offset(0.5, -0.5, 0.5), front.plus(ahead).offset(0.5, 0.2, 0.5)] : [];
    for (const point of [...points, ...blind]) {
      if (await body.scoop("lava", point)) {
        return true;
      }
    }
    return false;
  }

  /** Pours lava into the hole and water over it, takes the water back, and digs the obsidian. */
  async #cast({ stand, side }: Mould): Promise<void> {
    const body = this.#body;
    const niche = stand.plus(side);
    const hole = niche.plus(DOWN);
    const middle = niche.offset(0.5, 0, 0.5);
    await body.goTo(stand);
    await body.stepTo(stand, false, CENTRED);
    if (!this.#isObsidian(hole)) {
      if (!body.isSource(hole, "lava")) {
        await body.pour("lava", middle.plus(side.scaled(0.15)).offset(0, -1.01, 0), hole);
      }
      await body.pour("water", middle.plus(side.scaled(0.51)).offset(0, 0.5, 0), niche);
    }
    for (let left = 8; left > 0 && body.isSource(niche, "water"); left -= 1) {
      await body.scoop("water", middle.offset(0, 0.4, 0));
    }
    // What ran out of the niche dries up after a while. In water digging takes five times as long.
    await wait(1000);
    for (let left = 60; left > 0 && (body.isWet() || body.isFluid(niche)); left -= 1) {
      await wait(50);
    }
    if (!this.#isObsidian(hole)) {
      throw new Setback(`${body.block(hole).name} in the mould`);
    }
    await body.dig(hole);
    await wait(300);
    await body.pickUp(["obsidian"], 5, hole);
    this.#note("obsidian", { carries: body.carried("obsidian") });
  }

  /** Builds the frame in the rock beside a tunnel and lights it. Where that fails again and again it takes the frame along. */
  async build(): Promise<void> {
    try {
      if (this.#known.frame === undefined) {
        this.#known.frame = await this.#chooseFrame();
        this.#failures = 0;
      }
      await this.#buildFrame(this.#known.frame);
      await this.#light(this.#known.frame.inside, this.#known.frame.stand);
      this.#known.isLit = true;
      this.#failures = 0;
      this.#note("the portal is lit", { at: String(this.#known.frame.inside) });
    } catch (error) {
      if (error instanceof Setback && !this.#body.hasDied && error.message !== "died" ) {
        this.#failures += 1;
        if (this.#known.frame === undefined) {
          this.#leaveMould();
        } else if (this.#failures >= TRIES) {
          this.#failures = 0;
          await this.#takeApart(this.#known.frame);
          this.#leaveMould();
        }
      }
      throw error;
    }
  }

  /** The next frame starts from where the player is then, and not from the mould again. */
  #leaveMould(): void {
    this.#known.mould = undefined;
    this.#known.rim = undefined;
  }

  async #chooseFrame(): Promise<Frame> {
    const body = this.#body;
    const { mould, rim } = this.#known;
    if (mould !== undefined) {
      await body.goTo(mould.stand);
    }
    const { x, z } = rim?.ahead.scaled(-1) ?? HEADINGS[this.#failures % HEADINGS.length]!;
    for (let left = FRAME_DISTANCE; left > 0; left -= 1) {
      await body.tunnel(x, z, 0);
    }
    const stand = body.feet();
    const wall = [new Vec3(z, 0, x), new Vec3(-z, 0, -x)].find((side) => [0, 1].every((up) => body.isSolid(stand.plus(side).offset(0, up, 0))));
    if (wall === undefined) {
      throw new Setback("no wall for a frame here");
    }
    return { stand, inside: stand.plus(wall), along: new Vec3(x, 0, z) };
  }

  async #buildFrame(frame: Frame): Promise<void> {
    const body = this.#body;
    const { stand, inside, along } = frame;
    await body.goTo(stand);
    for (const at of [inside, inside.plus(along)]) {
      for (const up of [1, 0]) {
        await body.open(at.offset(0, up, 0));
      }
      if (!body.isSolid(at.plus(DOWN))) {
        await body.fill(at.plus(DOWN));
      }
      await body.stepTo(at, false, CENTRED);
      await body.open(at.offset(0, 2, 0));
    }
    for (const { from, at } of frameBlocks(frame)) {
      if (this.#isObsidian(at)) {
        continue;
      }
      await body.stepTo(from, false, CENTRED);
      await body.open(at);
      await body.place(at, ["obsidian"]);
    }
    await body.stepTo(inside, false, CENTRED);
    await body.stepTo(stand, false, CENTRED);
  }

  async #takeApart(frame: Frame): Promise<void> {
    const body = this.#body;
    this.#note("takes the frame apart");
    for (const { from, at } of frameBlocks(frame).toReversed()) {
      if (this.#isObsidian(at)) {
        await body.stepTo(from, false, CENTRED);
        await body.dig(at);
        await wait(300);
        await body.pickUp(["obsidian"], 5, at);
      }
    }
    this.#known.frame = undefined;
  }

  /** Strikes fire on the obsidian under a portal's lowest block, unless the portal is lit. */
  async #light(lowest: Vec3, from: Vec3): Promise<void> {
    const body = this.#body;
    const isLit = () => body.block(lowest).name === "nether_portal";
    if (isLit()) {
      return;
    }
    await body.stepTo(from, false, CENTRED);
    await body.hold("flint_and_steel");
    await body.attempt("lighting the portal", this.#bot.activateBlock(body.block(lowest.plus(DOWN)), UP, new Vec3(0.5, 1, 0.5)));
    for (let left = 20; left > 0 && !isLit(); left -= 1) {
      await wait(100);
    }
    if (!isLit()) {
      throw new Setback("the portal doesn't light");
    }
  }

  /** Goes through the portal from the overworld. */
  async enter(): Promise<void> {
    const { inside, stand } = this.#known.frame!;
    const body = this.#body;
    try {
      await body.goTo(stand);
      await this.#light(inside, stand);
      await this.#goThrough(inside, true);
      this.#failures = 0;
    } catch (error) {
      if (error instanceof Setback && !this.#body.hasDied && error.message !== "died") {
        this.#failures += 1;
        if (this.#failures >= 2 * TRIES) {
          // Building looks after it, and takes it apart if that doesn't work either.
          this.#note("goes over the portal again");
          this.#known.isLit = false;
          this.#failures = 0;
        }
      }
      throw error;
    }
    this.#known.gate = body.feet();
    this.#note("in the Nether", { at: String(this.#known.gate), health: this.#bot.health });
  }

  async #goThrough(gate: Vec3, toNether: boolean): Promise<void> {
    const body = this.#body;
    await body.stepTo(gate, false);
    for (let left = PORTAL_SECONDS * 10; left > 0 && this.#isInNether !== toNether; left -= 1) {
      await wait(100);
      await body.lookOut();
    }
    if (this.#isInNether !== toNether) {
      const { x, z } = this.#known.frame!.stand.minus(this.#known.frame!.inside);
      await body.stepTo(toNether ? this.#known.frame!.stand : gate.offset(x, 0, z), false);
      throw new Setback("the portal doesn't take the player");
    }
    await body.attempt("arriving", this.#bot.waitForChunksToLoad());
    await wait(1000);
  }

  /** Steps out of the portal in the Nether, looks around, and takes some of its rock along. */
  async lookAround(): Promise<void> {
    const body = this.#body;
    const bot = this.#bot;
    this.#known.gate ??= body.feet();
    if (body.block(body.feet()).name === "nether_portal") {
      await this.#stepOut(body.feet());
    }
    const outside = body.feet();
    const mobs = Object.values(bot.entities).filter((entity) => entity !== bot.entity && ["mob", "hostile", "passive", "animal"].includes(entity.type) && seesEntity(bot, entity));
    this.#note("looks around the Nether", { at: String(outside), mobs: mobs.map(({ name }) => name).join(", ") });
    const isPart = (at: Vec3) => at.distanceTo(this.#known.gate!) < 1.5 || at.equals(outside.plus(DOWN));
    // From above first: below the ground there may be lava.
    for (const at of seenBlocks(bot, NETHER_GROUND, 5, 30).filter((one) => body.canReach(one) && !isPart(one)).sort((one, other) => other.y - one.y).slice(0, TRIES)) {
      try {
        await body.open(at);
        await wait(300);
        await body.pickUp(NETHER_ROCK, 5, at);
        if (hasNetherRock(body.carried)) {
          this.#note("has a piece of the Nether");
          return;
        }
      } catch (error) {
        if (!(error instanceof DeadEnd)) {
          throw error;
        }
      }
    }
    const further = seenBlocks(bot, NETHER_GROUND, 16, 10).find((at) => !body.canReach(at));
    if (further === undefined && !body.isSolid(outside.offset(0, -2, 0))) {
      return this.#fetchFromAbove();
    }
    if (further === undefined) {
      // Under whatever else grows there it is rock.
      return body.tunnelToOneOf(HEADINGS, -1);
    }
    if (body.seesPath(further, 2)) {
      return body.walkNear(further, 2, 15);
    }
    const from = body.feet();
    const sides = HEADINGS.toSorted((one, other) => from.plus(one).distanceTo(further) - from.plus(other).distanceTo(further));
    await body.tunnelToOneOf(sides, further.y > from.y + 2 ? 1 : 0);
  }

  /** From a ledge in the open, in a shaft it builds up to the roof of the Nether, and down in it again. */
  async #fetchFromAbove(): Promise<void> {
    const body = this.#body;
    const { y } = body.feet();
    this.#note("builds a shaft up to the rock");
    await body.whileBusy(async () => {
      try {
        while (!hasNetherRock(body.carried)) {
          const above = body.feet().offset(0, 2, 0);
          if (body.isSolid(above) || body.isFluid(above)) {
            await body.open(above);
            await wait(500);
          } else {
            await body.rise();
          }
        }
        this.#note("has a piece of the Nether");
      } finally {
        await body.sinkTo(y);
      }
    });
  }

  async #stepOut(gate: Vec3): Promise<void> {
    const body = this.#body;
    const sides = body.block(gate).getProperties().axis === "x" ? [new Vec3(0, 0, 1), new Vec3(0, 0, -1)] : [new Vec3(1, 0, 0), new Vec3(-1, 0, 0)];
    // A side with ground to stand on comes first.
    const isGround = (side: Vec3) => body.isSolid(gate.plus(side).plus(DOWN)) && !body.isSolid(gate.plus(side));
    await body.tunnelToOneOf(sides.toSorted((one, other) => Number(isGround(other)) - Number(isGround(one))), 0);
  }

  /** Goes back through the portal it came out of. */
  async leave(): Promise<void> {
    const body = this.#body;
    const gate = this.#known.gate ??= body.feet();
    const outside = HEADINGS.map((side) => gate.plus(side)).toSorted((one, other) => one.distanceTo(body.feet()) - other.distanceTo(body.feet()))
      .find((at) => !body.isSolid(at) && body.block(at).name !== "nether_portal" && body.isSolid(at.plus(DOWN)));
    if (outside !== undefined) {
      await body.goTo(outside);
      await this.#light(gate, outside);
    }
    await this.#goThrough(gate, false);
    this.#note("back from the Nether", { at: String(body.feet()), health: this.#bot.health });
  }
}
