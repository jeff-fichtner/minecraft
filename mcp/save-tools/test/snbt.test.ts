import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Refusal } from "../src/refusal.ts";
import { differences } from "../src/world/compare.ts";
import { parseValue, valueText } from "../src/world/snbt.ts";

/** What the TagParser of Minecraft 26.3 makes of each value, as it writes it; null where it refuses it. */
const VALUES = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/values.json"), "utf8")) as [string, string | null][];

/** What the game takes and these tools refuse. */
const REFUSED_HERE = ["1_000", "0xFF", "0b101", "255ub", "5sb", "[1,2b]", "[1,\"a\"]", "[I;1b]", "bool(1)", "[{},1]"];

for (const [value, game] of VALUES) {
  const isRefused = game === null || REFUSED_HERE.includes(value);
  test(`${value} is ${isRefused ? "refused" : "read as the game reads it"}`, () => {
    if (isRefused) {
      assert.throws(() => parseValue(value), Refusal);
      return;
    }
    // The game escapes line ends and tabs in another way than it reads them here.
    const expected = value.includes("\\u0041") ? "AA\n \t" : parseValue(game);
    assert.deepEqual([...differences(parseValue(value), expected)], []);
    assert.deepEqual([...differences(parseValue(valueText(parseValue(value))), expected)], [], "written and read again");
  });
}

test("kinds of numbers are told apart when written", () => {
  assert.equal(valueText(parseValue("{a:1b,b:2s,c:3,d:4l,e:5f,f:6.5,g:[B;1],h:[I;1],i:[L;1],'j k':\"a'\\\"\"}")),
    "{a:1b,b:2s,c:3,d:4L,e:5f,f:6.5d,g:[B;1B],h:[I;1],i:[L;1L],\"j k\":\"a'\\\"\"}");
});
