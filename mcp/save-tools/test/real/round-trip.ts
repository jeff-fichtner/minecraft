import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { packFile, readTree, unpackFile, writeTree } from "../../src/world/nbt.ts";
import { Region } from "../../src/world/region.ts";
import { comesBack } from "../../src/world/unchanged.ts";
import { testWorlds, writableFiles } from "./worlds.ts";

/** Reads every value in a share of the files, writes it again, packs and unpacks it, and compares. */
export function roundTrip(share: number, shares: number): void {
  test(`every file comes back the same when written unchanged (${share} of ${shares})`, async (t) => {
    const files = testWorlds().flatMap(writableFiles).sort((a, b) => b.size - a.size).filter((_, at) => at % shares === share - 1);
    const count = { files: 0, chunks: 0, "same bytes": 0, "same contents": 0 };
    const check = async (bytes: Buffer, name: string) => {
      const tree = await readTree(bytes);
      const outcome = await comesBack(tree, bytes);
      assert.notEqual(outcome, "different", name);
      count[outcome as "same bytes"] += 1;
      return await writeTree(tree);
    };
    for (const { path } of files) {
      const file = readFileSync(path);
      count.files += 1;
      if (!path.endsWith(".mca")) {
        const written = await check(unpackFile(file), path);
        assert.ok(unpackFile(packFile(written, file)).equals(written), path);
        continue;
      }
      const outside = () => assert.fail(`${path} has a chunk outside the region`);
      const region = new Region(file, path, outside);
      const written = new Map<number, Buffer>();
      for (const index of region.indexes) {
        written.set(index, await check(region.bytes(index)!, `${path} ${index}`));
        region.set(index, written.get(index)!);
        count.chunks += 1;
      }
      const again = new Region(region.toFile(), path, outside);
      assert.deepEqual(again.indexes.sort(), [...written.keys()].sort(), path);
      for (const [index, bytes] of written) {
        assert.ok(again.bytes(index)!.equals(bytes), `${path} ${index}`);
        assert.equal(again.stored(index)!.time, region.stored(index)!.time);
      }
    }
    t.diagnostic(JSON.stringify(count));
  });
}
