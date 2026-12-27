import type pathfinding from "mineflayer-pathfinder";
import { Vec3 } from "vec3";

type Movements = InstanceType<typeof pathfinding.Movements>;
type Move = Parameters<Movements["getNeighbors"]>[0];

const SIDES = [new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1)];
/** Swimming up a block, and up onto a bank. */
const RISE_COST = 2;
const BANK_COST = 3;

const moveTo = (from: Move, { x, y, z }: Vec3, cost: number) =>
  Object.assign(new Vec3(x, y, z), { remainingBlocks: from.remainingBlocks, cost, toBreak: [], toPlace: [], parkour: false, hash: `${x},${y},${z}` }) as unknown as Move;

/** The path planner by itself neither rises in water nor gets out of it onto a bank that is higher than the water. A swimmer does. */
export function swimUp(moves: Movements): void {
  const others = moves.getNeighbors.bind(moves);
  const isOpen = (at: Vec3, side: Vec3, up: number) => {
    const block = moves.getBlock(at, side.x, up, side.z);
    return block.safe && !block.physical;
  };
  const here = new Vec3(0, 0, 0);
  moves.getNeighbors = (from) => {
    const found = others(from);
    const at = new Vec3(from.x, from.y, from.z);
    if (!moves.getBlock(at, 0, 0, 0).liquid || !isOpen(at, here, 1)) {
      return found;
    }
    if (moves.getBlock(at, 0, 1, 0).liquid) {
      found.push(moveTo(from, at.offset(0, 1, 0), RISE_COST));
      return found;
    }
    for (const side of SIDES) {
      const bank = moves.getBlock(at, side.x, 0, side.z);
      if (bank.physical && bank.height <= at.y + 1 && isOpen(at, side, 1) && isOpen(at, side, 2)) {
        found.push(moveTo(from, at.plus(side).offset(0, 1, 0), BANK_COST));
      }
    }
    return found;
  };
}
