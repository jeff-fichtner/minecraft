# Player bot

Plays Minecraft by itself as an ordinary player: from an empty inventory in a new world to an iron pickaxe. It joins a server
on this computer only, on [Mineflayer](https://github.com/PrismarineJS/mineflayer) (MIT). Mineflayer's releases go up to
Minecraft 26.1, so it plays on Mojang's 26.1.2 server.

## Settings

All are required and none has a default: see `.env.example`. `npm ci` installs what it needs (Node 24 or later, and
`JAVA_HOME` at the Java the server needs).

The server jar comes from Mojang: the `server` download of 26.1.2 in the
[version list](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json). Beside it goes an `eula.txt` with `eula=true`,
after reading https://aka.ms/MinecraftEULA.

## Playing

`npm run play -- <name> <worlds> [seeds]` makes that many new worlds, one after the other, and plays each for at most 30
minutes. Without seeds they are random. A folder with the run's name keeps each world, what the player did
(`world-1.jsonl`), what the server said (`world-1-server.log`) and `results.json`.

A server starts only when 4 GB of memory stays free beside it, and waits up to an hour for that. When less stays free while it
plays, the player leaves the world, and loads it again as it left it once there is room; `results.json` counts these loads.
Servers run at below-normal priority.

## What it does

From what it carries it decides what is next (`src/needs.ts`): wood, a wooden pickaxe, stone by a staircase down, stone tools
and a furnace, iron, smelting, an iron pickaxe. A failed step or a death needs no plan of its own: the same question is asked
again.

For iron it goes down a staircase to height 16, where there is most of it below the mountains, then along a tunnel, and takes
the ore it sees on the way.

## What it may know

The server gives no operator rights, and a run's seed is written down but not told to the player. A server tells every client
about all the blocks nearby, those inside the rock too, so:

- **What it looks for, it has to see** (`src/sight.ts`): a clear line from its eyes to a side of the block, and in the dark no
  further than 6 blocks.
- **It doesn't plan through rock.** The path planner knows the ground around the player, seen or not, but may dig through
  nothing but leaves. Tunnels go straight on, or to ore it has seen.
- **An iron pickaxe counts when the server finds it** in the player's inventory.

## Files

- `src/needs.ts`: what is next.
- `src/play.ts`: how each of those is done.
- `src/body.ts`: walking, digging, placing, picking up, fighting and resting.
- `src/sight.ts`: what the player can see.
- `src/runs.ts`: new worlds, one after the other, and what came of them.
- `../../server/game-server.mts`: the server, which the save tools' tests use too.

## Checks

`npm run check` checks the types and runs the tests of what is next and of what can be seen. They start no server.
