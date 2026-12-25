import type { Bot } from "mineflayer";
import type { Entity } from "prismarine-entity";
import { Vec3 } from "vec3";

const FACES = [new Vec3(0, 1, 0), new Vec3(0, -1, 0), new Vec3(1, 0, 0), new Vec3(-1, 0, 0), new Vec3(0, 0, 1), new Vec3(0, 0, -1)];
/** How far a player makes out a block in the dark. */
const DARK_SIGHT = 6;
const LIT = 4;

export const neighbours = (at: Vec3) => FACES.map((face) => at.plus(face));
export const eyes = (bot: Bot) => bot.entity.position.offset(0, 1.62, 0);

/** The first block on a straight line between two places, or null when the line is clear. */
function firstBetween(bot: Bot, from: Vec3, to: Vec3): Vec3 | null {
  const way = to.minus(from);
  const distance = way.norm();
  const hit = bot.world.raycast(from, way.scaled(1 / distance), distance) as { position: Vec3 } | null;
  return hit === null ? null : hit.position;
}

/**
 * Whether a player who stands here could see the block by turning their head. The server tells a client about every block
 * nearby, also those inside the rock, so everything the player looks for goes through here.
 */
export function sees(bot: Bot, at: Vec3): boolean {
  const from = eyes(bot);
  for (const face of FACES) {
    const surface = at.offset(0.5, 0.5, 0.5).plus(face.scaled(0.5));
    const toEye = from.minus(surface);
    const outside = bot.blockAt(at.plus(face), false);
    if (toEye.dot(face) <= 0 || outside === null || outside.boundingBox === "block") {
      continue;
    }
    if (toEye.norm() > DARK_SIGHT && Math.max(outside.light, outside.skyLight) < LIT) {
      continue;
    }
    const hit = firstBetween(bot, from, surface.minus(face.scaled(0.01)));
    if (hit === null || hit.equals(at)) {
      return true;
    }
  }
  return false;
}

/** The nearest blocks of these kinds the player can see, nearest first. */
export function seenBlocks(bot: Bot, names: string[], distance: number, most: number): Vec3[] {
  const matching = names.map((name) => bot.registry.blocksByName[name]!.id);
  const seen: Vec3[] = [];
  for (const at of bot.findBlocks({ matching, maxDistance: distance, count: 600 })) {
    if (seen.length === most) {
      break;
    }
    if (sees(bot, at)) {
      seen.push(at);
    }
  }
  return seen;
}

export function seesEntity(bot: Bot, entity: Entity): boolean {
  return firstBetween(bot, eyes(bot), entity.position.offset(0, entity.height * 0.8, 0)) === null;
}
