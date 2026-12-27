import { Vec3 } from "vec3";

/** Further apart than this, two places the player was in one after the other don't make a way: it fell far, or came to life again. */
const ONE_STEP = 3.5;

/** Over land it is easier to get to a place far off than to one far below. */
const overLand = (one: Vec3, other: Vec3) => Math.hypot(one.x - other.x, one.z - other.z) + 3 * Math.abs(one.y - other.y);

function nearestOf(places: Iterable<Vec3>, to: Vec3, distance = (one: Vec3, other: Vec3) => one.distanceTo(other)): Vec3 | undefined {
  let best: Vec3 | undefined;
  for (const at of places) {
    if (best === undefined || distance(at, to) < distance(best, to)) {
      best = at;
    }
  }
  return best;
}

/** The ways the player has gone, by which it finds back to a place as a player who remembers them does. */
export class Ways {
  readonly #next = new Map<string, Map<string, Vec3>>();
  readonly #places = new Map<string, Vec3>();
  #last: Vec3 | undefined;

  /** The player is in this block now. */
  add(at: Vec3): void {
    if (this.#last?.equals(at) === true) {
      return;
    }
    const key = String(at);
    if (!this.#places.has(key)) {
      this.#places.set(key, at);
      this.#next.set(key, new Map());
    }
    if (this.#last !== undefined && this.#last.distanceTo(at) <= ONE_STEP) {
      this.#next.get(key)!.set(String(this.#last), this.#last);
      this.#next.get(String(this.#last))!.set(key, at);
    }
    this.#last = at;
  }

  /** The place it has been in that is nearest to here. */
  nearest(to: Vec3): Vec3 | undefined {
    return nearestOf(this.#places.values(), to);
  }

  /** The shortest way it knows from a place it has been in to where it comes nearest to another, or nothing when it doesn't know the first. */
  towards(from: Vec3, to: Vec3): Vec3[] | undefined {
    const cameFrom = this.#allFrom(from);
    const end = nearestOf(this.#placesIn(cameFrom), to);
    if (end === undefined) {
      return undefined;
    }
    const way: Vec3[] = [];
    for (let step: Vec3 | undefined = end; step !== undefined; step = cameFrom.get(String(step))) {
      way.unshift(step);
    }
    return way;
  }

  /** The shortest way it knows between two places it has been in, both included, or nothing when it knows none. */
  between(from: Vec3, to: Vec3): Vec3[] | undefined {
    const way = this.towards(from, to);
    return way?.at(-1)?.equals(to) === true ? way : undefined;
  }

  /** How many places it knows. */
  get size(): number {
    return this.#places.size;
  }

  /** Where to get onto the ways that lead to a place, for somebody who isn't on them. */
  entranceTo(place: Vec3, from: Vec3): Vec3 | undefined {
    const end = this.nearest(place);
    return end === undefined ? undefined : nearestOf(this.#placesIn(this.#allFrom(end)), from, overLand);
  }

  #placesIn(found: Map<string, unknown>): Vec3[] {
    return [...found.keys()].flatMap((key) => this.#places.get(key) ?? []);
  }

  /** Every place there is a way to, with the one before it on the shortest. */
  #allFrom(from: Vec3): Map<string, Vec3 | undefined> {
    const cameFrom = new Map<string, Vec3 | undefined>([[String(from), undefined]]);
    const queue = [from];
    for (let next = 0; next < queue.length; next += 1) {
      const at = queue[next]!;
      for (const [key, place] of this.#next.get(String(at)) ?? []) {
        if (!cameFrom.has(key)) {
          cameFrom.set(key, at);
          queue.push(place);
        }
      }
    }
    return cameFrom;
  }
}
