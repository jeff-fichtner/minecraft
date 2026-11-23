# Local test server

A private server on this machine for testing bots. Not exposed to the internet.

## Setup
1. Install Java 21 (e.g. Eclipse Temurin).
2. Download a Paper jar for the version you want from https://papermc.io/downloads/paper
   and save it here as `paper.jar`.
3. Copy `eula.txt.example` to `eula.txt` after reading the Minecraft EULA.
4. Run `.\start.ps1`.

## Notes
- `server.properties` has `online-mode=false` so bots can join without Microsoft accounts.
  That's fine for a server bound to your own machine; turn it back on before letting anyone else connect.
- Match the bot's Minecraft version to the server version (Mineflayer can usually auto-detect).
- World data (`world*/`), logs, and the jar are gitignored.
