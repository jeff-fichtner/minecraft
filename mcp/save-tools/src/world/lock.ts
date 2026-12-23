import { closeSync, openSync, readSync } from "node:fs";
import { basename, join } from "node:path";
import { Refusal } from "../refusal.ts";

export const LOCK = "session.lock";

/** While the game has a world open it holds a lock on this file, and Windows lets nobody else read it. */
export function isOpenInGame(world: string): boolean {
  let file: number;
  try {
    file = openSync(join(world, LOCK), "r");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return false;
    }
    if (code === "EBUSY") {
      return true;
    }
    throw error;
  }
  try {
    readSync(file, Buffer.alloc(1));
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EBUSY") {
      return true;
    }
    throw error;
  } finally {
    closeSync(file);
  }
}

export function refuseIfOpen(world: string): void {
  if (isOpenInGame(world)) {
    throw new Refusal(`the game has ${basename(world)} open; leave the world first`);
  }
}
