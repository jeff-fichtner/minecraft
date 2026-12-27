# Player bot

Plays Minecraft by itself as an ordinary player: from an empty inventory in a new world to the Nether and back. It joins a server
on this computer only, on [Mineflayer](https://github.com/PrismarineJS/mineflayer) (MIT). Mineflayer's releases go up to
Minecraft 26.1, so it plays on Mojang's 26.1.2 server.

## Settings

All are required and none has a default: see `.env.example`. `npm ci` installs what it needs (Node 24 or later).

The server jar comes from Mojang: the `server` download of 26.1.2 in the
[version list](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json). Beside it goes an `eula.txt` with `eula=true`,
after reading https://aka.ms/MinecraftEULA.

## Playing

`npm run play -- <name> <worlds> [seeds]` makes that many new worlds, one after the other, and plays each for at most two
hours. Without seeds they are random. A folder with the run's name keeps each world, what the player did
(`world-1.jsonl`), what the server said (`world-1-server.log`) and `results.json`, with the minute each step was reached. Started
again under the same name, a run gets more worlds; with 0 worlds it only adds up what is there.

Every world that was begun is in the results; one this program was stopped in is added at the next start of the run. A world
that something other than the player ended, like a server that went down or this program being stopped, is marked
`isBrokenOff` and left out of the count. Being kicked for what it did, or a fault in the player, counts as not getting there.

A server starts only when 4 GB of memory stays free beside it, and waits up to an hour for that. When less stays free while it
plays, the player leaves the world once its table or furnace is packed up, and loads it again once there is room;
`results.json` counts these loads. Servers run at below-normal priority, and stop with the program. Only when the program is
ended by force does its server stay.

## What it does

From what it carries it decides what is next (`src/needs.ts`). A failed step or a death needs no plan of its own: the same
question is asked again.

1. **Iron pickaxe**: wood, a wooden pickaxe, stone by a staircase down, stone tools and a furnace, three iron.
2. **Iron gear**: 32 more iron for a shield, two buckets, armour, and flint and steel. It looks at height 16, where there is most
   of it below the mountains, and smelts 16 at a time in several furnaces. Coal, gravel for the flint, and water for a bucket it
   takes when it comes upon them.
3. **Diamond pickaxe**: three diamonds, at height -58. Stone pickaxes do the digging, the iron one is kept for the diamonds.
4. **Obsidian**: it goes to lava it has seen, and stands above it at its edge. In the wall of its tunnel it digs a niche with a hole
   in the floor. One bucket of lava goes into the hole and water over it, which makes one obsidian: ten times.
5. **Portal**: a frame without corners, in the rock beside the tunnel, lit with flint and steel.
6. **Nether**: it steps out of the portal, notes which mobs it sees, takes a piece of its rock, and goes back through. From a ledge
   over a lava sea it builds a closed shaft up to the rock of the roof, and comes down in it again.

Below ground it digs its own tunnels. Water, lava and deep drops are closed off and remembered, and the next tunnel is laid
around them (`src/course.ts`), or below or above when they are on all sides. It remembers the ways it has gone (`src/ways.ts`),
and finds back by them to lava and water it saw, and to where it died: what it carried lies there, and is worth going back for
unless it fell into lava.

It fights what attacks it, at arm's length, with its shield up between the blows against arrows and creepers. It takes meat
along when it sees animals near its first trees, and looks for more for up to five minutes before it goes below ground, once
in each life, because without food it does not heal there. It cooks the meat with the iron, and eats and rests when it is hurt.

Above ground it walks in legs of 48 blocks to where it has not been, along the coast rather than out to sea, and not down into
caves. When it would look for wood, water or food up there at night with anything on it that is worth keeping, or has died that
night already, it digs itself in and waits for the morning.

## What it may know

The server gives no operator rights, and a run's seed is written down but not told to the player. A server tells every client
about all the blocks nearby, those inside the rock too, so:

- **What it looks for, it has to see** (`src/sight.ts`): a clear line from its eyes to a side of the block, not through rock
  or lava, and in the dark no further than 6 blocks, except in the Nether, which glows by itself. The same goes for mobs and for what lies on the ground, except for what
  lies where the player just dug: it digs to that.
- **It places a block only against a side its crosshair gets to**, and leans over an edge for that.
- **It doesn't plan through rock.** The path planner knows the ground around the player, seen or not, but digs through nothing
  but leaves and places nothing. Tunnels go straight on, or to ore it has seen.
- **It knows where the sea is up to 48 blocks ahead**, from the same ground, hidden behind a hill or not.
- **It stops before water, lava or a drop that is behind the block it just opened**, as a player who looks into the hole does.
- **Lava it dips up is lava it sees**, or lies under lava that flows, where it dips on the off chance as a player would.
- **It has been to the Nether and back when the server finds it** in the overworld again, with a piece of the Nether's rock or
  soil and with the advancement for entering the Nether.

## Files

- `src/needs.ts`: what is next.
- `src/play.ts`: how each of those is done, up to the diamond pickaxe.
- `src/portal.ts`: obsidian, the portal, and the Nether.
- `src/swim.ts`: what the path planner has to be told about swimming.
- `src/course.ts`, `src/ways.ts`: which way to dig on, and the way back.
- `src/memory.ts`: what the player remembers of its world.
- `src/body.ts`: walking, digging, placing, picking up, fighting and resting.
- `src/sight.ts`: what the player can see.
- `src/runs.ts`: new worlds, one after the other, and what came of them.
- `../../server/game-server.mts`: the server, which the save tools' tests use too.

## Checks

`npm run check` checks the types and runs the tests that start no server: of what is next, what can be seen, the ways, and
what is put right in the library's data.

`npm run test:game` lets the player play the late steps in new worlds, with its gear given to it: from lava and water to the Nether
and back, and back down for its things after a death. It takes about five minutes and the memory of one server.
