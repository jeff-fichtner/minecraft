# Minecraft

Bots, an MCP server for AI-controlled players, build plans, and a local test server.

## Layout
| Folder | What goes there |
|---|---|
| `plans/` | Bot behavior specs and build plans (copy `plans/_template.md`). |
| `server/` | Local Paper test server. Only config + start script are committed; world and jar are gitignored. |
| `bots/` | Bot projects. Start with `bots/mineflayer-bot/` (Node, [Mineflayer](https://github.com/PrismarineJS/mineflayer)). |
| `mcp/` | MCP server(s) that expose bot actions as tools, e.g. `mcp/minecraft-mcp/`. Built on top of the bot code. |
| `schematics/` | `.litematic` / `.schem` / `.nbt` build files. |
| `mods/` | Our own Fabric mods, built and deployed to the main instance ([mods/README.md](mods/README.md)). |
| `instances/` | How the Prism Launcher instances are organised and upgraded ([instances/README.md](instances/README.md)). |
| `scripts/` | The `mc` command (on the user PATH): `mc play [world]`, `mc deploy <mod>`, `mc mods`, `mc worlds`, `mc where`. |
| `archive/` | Zipped old instances. Gitignored, local to this PC. |

## How the pieces fit
```
AI client (Claude etc.)  ──MCP──▶  mcp/minecraft-mcp  ──uses──▶  bots/ (Mineflayer)  ──▶  server/ (local Paper)
```
Keep game logic (pathfinding, mining, building) in `bots/` so it works without MCP too;
the MCP server should be a thin layer that maps tools → bot functions.

## Local server quick start
See [server/README.md](server/README.md).
