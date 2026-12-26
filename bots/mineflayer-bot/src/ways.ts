import { Vec3 } from "vec3";

/** Further apart than this, two places the player was in one after the other don't make a way: it fell far, or came to life again. */
const ONE_STEP = 2.5;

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
    let best: Vec3 | undefined;
    for (const at of this.#places.values()) {
      if (best === undefined || at.distanceTo(to) < best.distanceTo(to)) {
        best = at;
      }
    }
    return best;
  }

  /** The shortest way it knows between two places it has been in, both included, or nothing when it knows none. */
  between(from: Vec3, to: Vec3): Vec3[] | undefined {
    const cameFrom = new Map<string, Vec3 | undefined>([[String(from), undefined]]);
    const queue = [from];
    for (let next = 0; next < queue.length; next += 1) {
      const at = queue[next]!;
      if (at.equals(to)) {
        const way: Vec3[] = [];
        for (let step: Vec3 | undefined = at; step !== undefined; step = cameFrom.get(String(step))) {
          way.unshift(step);
        }
        return way;
      }
      for (const [key, place] of this.#next.get(String(at)) ?? []) {
        if (!cameFrom.has(key)) {
          cameFrom.set(key, at);
          queue.push(place);
        }
      }
    }
    return undefined;
  }
}
