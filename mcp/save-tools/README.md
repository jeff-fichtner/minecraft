# Minecraft save tools

An MCP server that reads Minecraft Java worlds and writes changed copies of them as new worlds, with the game closed. The
worlds themselves are only read, and one the game has open isn't read at all.

On this PC it is registered as `minecraft-saves`. It runs on Windows only: elsewhere it can't tell whether the game has a world open.

## Settings

All are required and none has a default. The server names the first one that is missing or wrong and stops.

| Setting | What it is |
|---|---|
| `MINECRAFT_WORLDS` | The folders worlds are read from, with a semicolon between them. Nothing is written there. |
| `MINECRAFT_WORLD_COPIES` | The folder changed copies are written to. It can't be in a folder above, in a game's own folder, or in a world. |
| `MINECRAFT_GAME_DATA` | The blocks, items and rules of the Minecraft version whose worlds are edited, in the file made below |

`npm ci` installs what the server needs (Node 24 or later). `npm run game-data -- <server jar> <file>` asks a Minecraft server
jar for its blocks, items and rules and writes them to a file; it needs `JAVA_HOME` and starts no server. `node src/server.ts`
starts the MCP server on standard input and output.

## Tools

| Tool | What it does |
|---|---|
| `list_worlds` | The worlds that can be read, copies among them |
| `overview` | Version, seed, spawn, difficulty, clocks, weather, rules, data packs, dimensions and players |
| `players` | Each player's place, health, food, XP, slots and ender chest |
| `containers` | What chests, furnaces, chest minecarts and the like hold |
| `area` | The blocks in a box, counted, and all that its block entities keep |
| `scoreboards` | Objectives and scores |
| `storages` | Command storages, where data packs keep their own values |
| `edit_world` | Makes one or more edits in a copy of a world |

Worlds from Minecraft 1.21.7 on are read; older ones keep things in other forms and are refused. Only worlds of the version the game data is from are edited.

`edit_world` takes a list of edits. When one can't be made there is no copy, and the answer says why.

| Edit | Sets |
|---|---|
| `rule`, `time`, `weather`, `difficulty` | What the commands of those names set |
| `player_slot` | What a slot of the inventory, the armour, the off-hand or the ender chest holds |
| `player_xp`, `player_health`, `player_place` | Levels and progress; health; place, dimension and where the player looks |
| `container_slot` | What a slot of a chest, furnace, hopper or the like holds |
| `score` | A holder's score in an objective |
| `storage` | One value in a command storage |
| `blocks` | A box filled with one block |

The copy gets the name it is given, both for its folder and in the game's list of worlds. To play it, move it into an
instance's `saves` folder. Before the answer it is read back: every file no edit touches has to be the same bytes, and in the
others nothing may differ but what the edits said they touch. Otherwise the copy is taken away again. Until it is complete its
folder is called `.unfinished-` and some letters; one that stays behind was stopped halfway and can be deleted.

Values for `storage` and for an item's components are written as in the game's commands, such as `{damage:5}` or `[I;1,2]`.
Numbers in hexadecimal, in binary or with underscores, and lists of unlike values, are refused.

## What an edit doesn't do

- **Neighbours of changed blocks don't notice**: fences don't join, water doesn't flow and sand doesn't fall until something
  next to them changes, as with the `fill` command's `strict`. Each half of a door or a bed is set by itself.
- **Light and heights** are left to the game. A block edit takes the heights out of the chunks it changes and the light out of
  every chunk of the dimension, as the game's own "erase cached data" does, and the game works both out again as it loads each
  chunk. Clearing only the chunks around the edit leaves dark patches, because light doesn't flow out of a chunk that kept its
  own.
- **The values in an item's components** aren't checked, only their names. The game drops an item it can't read.
- **What is where a player is moved to** isn't looked at; `area` shows it.

These are refused:

- A chest nobody has opened yet: the game decides what is in it when it is opened.
- Jukeboxes, lecterns, chiseled bookshelves, decorated pots and campfires, whose contents also show in the block or are kept in
  another way, and entities that carry items, such as chest minecarts.
- Blocks in a chunk the world hasn't finished making, which the game would make over them.
- Moving a player who rides something or lies in a bed, and healing a dead one.
- A score the game itself writes, such as one that shows health.
- A command storage or an objective that isn't there: the pack makes those.
- Players and chunks that an updated world still keeps as an older version stored them, until the game has loaded them.
- A chunk of over 1 MB, which the game keeps in a file of its own, and chunks packed with LZ4, which are not read either. As a
  block edit clears the light of a whole dimension, one such chunk stops block edits anywhere in it.

## How a world is read

Values are in the open NBT format, read and written with [NBTify](https://github.com/Offroaders/NBTify) (MIT). A file that
wouldn't come back the same when written unchanged is not used.

- `src/world/region.ts`: a region file, 32 by 32 chunks, each packed by itself. A chunk that isn't changed keeps its bytes.
- `src/world/world.ts`: where a world keeps what, in the form of Minecraft 26 and the one before it.
- `src/world/blocks.ts`: the blocks of a chunk. From Minecraft 26.3 on, a block whose properties all have their default is
  stored by its name alone.
- `src/world/snbt.ts`: values as commands write them.
- `src/world/light.ts`: taking light away for the game to work out again.
- `src/world/compare.ts`, `src/world/unchanged.ts`: what differs between two trees of values, and whether one comes back the
  same.
- `src/world/lock.ts`: whether the game has a world open.
- `scripts/GameData.java`: what the server jar is asked for.

## Checks

`npm run check` checks the types and runs the tests on made-up worlds.

`npm run check:all` also runs these, with the settings in `.env` (see `.env.example`):

- `npm run test:real`: reads every world in the folders `MINECRAFT_TEST_WORLDS` names, writes every value again in memory, and
  compares. It writes nothing.
- `npm run test:game`: starts a Minecraft server on 127.0.0.1 with at most 1 GB of memory, one at a time and only when 4
  GB more stays free (it waits up to an hour for that), makes a world, edits copies of it and of the real worlds, and
  reads the values back with the game's own commands. A small test program joins as a player, so that a player's values
  can be read. The difficulty is read by the code behind the game's own list of worlds, because a server takes it from
  its own settings. The folders are taken away afterwards.
