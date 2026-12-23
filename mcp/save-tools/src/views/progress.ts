import { compound, compounds, numberOf, plain, text, type CompoundTag } from "../world/nbt.ts";
import { valueText } from "../world/snbt.ts";
import type { Tree, World } from "../world/world.ts";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export async function scoreboardFile(world: World): Promise<Tree> {
  return await world.required(world.dataPath("scoreboard"));
}

export function findScore(scoreboard: CompoundTag, objective: string, holder: string): CompoundTag | undefined {
  return compounds(scoreboard.PlayerScores).find((score) => score.Objective === objective && score.Name === holder);
}

/** The objectives, each with its holders and their scores. A score of 0 is stored without its number. */
export async function readScores(world: World, objective: string | undefined, holder: string | undefined): Promise<unknown[]> {
  const scoreboard = compound((await scoreboardFile(world)).data.data);
  const scores = compounds(scoreboard.PlayerScores).filter((score) => holder === undefined || score.Name === holder);
  return compounds(scoreboard.Objectives)
    .filter((entry) => objective === undefined || entry.Name === objective)
    .map((entry) => ({
      objective: text(entry.Name),
      criteria: text(entry.CriteriaName) ?? "dummy",
      shownAs: plain(entry.DisplayName),
      scores: Object.fromEntries(scores.filter((score) => score.Objective === entry.Name).map((score) => [text(score.Name)!, numberOf(score.Score) ?? 0])),
    }))
    .filter((entry) => holder === undefined || Object.keys(entry.scores).length > 0);
}

export function storagePath(world: World, namespace: string): string {
  return world.isCurrentLayout ? `data/${namespace}/command_storage.dat` : `data/command_storage_${namespace}.dat`;
}

function storageNamespaces(world: World): string[] {
  const folder = join(world.folder, "data");
  const names = existsSync(folder) ? readdirSync(folder) : [];
  return world.isCurrentLayout
    ? names.filter((name) => existsSync(join(world.folder, storagePath(world, name))))
    : names.flatMap((name) => /^command_storage_(.+)\.dat$/.exec(name)?.[1] ?? []);
}

/** Every storage with its contents as commands write them, which keeps the kind of each number. */
export async function readStorages(world: World): Promise<Record<string, string>> {
  const storages: Record<string, string> = {};
  for (const namespace of storageNamespaces(world)) {
    const contents = compound(compound((await world.required(storagePath(world, namespace))).data.data).contents);
    for (const [name, value] of Object.entries(contents)) {
      storages[`${namespace}:${name}`] = valueText(value!);
    }
  }
  return storages;
}
