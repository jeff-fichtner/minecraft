# Extras carried into every instance

Everything here is added on top of Fabulously Optimized and follows each upgrade.
Edit this file to change what carries over; [upgrade.md](upgrade.md) reads it.

## Mods
Installed from Modrinth, in the version built for the instance's Minecraft version and Fabric.

| Mod | Modrinth slug | Notes |
|---|---|---|
| Freecam | `freecam` | Detached camera |
| FallingTree | `fallingtree` | Whole-tree chopping |
| Jade | `jade` | Shows the block or mob you're looking at |
| AppleSkin | `appleskin` | Hunger and saturation on the HUD |
| Xaero's Minimap | `xaeros-minimap` | Corner minimap |
| Xaero's World Map | `xaeros-world-map` | Full map, waypoints |
| Status Effect Bars | `status-effect-bars` | Effect timers |
| Mouse Tweaks | `mouse-tweaks` | Faster inventory dragging |
| Shulker Box Tooltip | `shulkerboxtooltip` | Shulker contents on hover |
| Inventory Profiles Next | `inventory-profiles-next` | Inventory sorting; needs libIPN (`libipn`) |

Left out because it crashes with Fabulously Optimized: Distant Horizons (`distanthorizons`).
On 26.3 (2026-11-22) Polytone's Distant Horizons support threw "Distant Horizons gave Polytone a
Biome that is not in the current client level registry" mid-game. At each upgrade, check both
mods' changelogs for a fix before adding it back.

Wanted but missing a 26.3 release on 2026-11-22: Advanced X-ray (`advanced-xray`; our Ore X-Ray
covers it), Immersive Portals (`immersiveportals`), Advanced HUD (`advancedhud`). Check again at each upgrade.

Mod settings worth carrying (once they exist): Xaero's waypoints live per world in
`xaero/` inside the game folder; copy that folder with the worlds.

## Our own mods
Built from this project's `mods/` folder, not downloaded. Deploying a mod (building it and
copying the jar into the main instance's `mods/`) adds or updates its row here. Testing during
development runs in Loom's bare test client (`gradlew runClient`), not in a Prism instance.

| Mod | Folder | Status |
|---|---|---|
| Join Greeting | `mods/join-greeting/` | in development |
| Ore X-Ray | `mods/ore-xray/` | in development |

Status is `in development` or `ready`.

## Shaders
Copied from the previous instance's `shaderpacks/`, with their settings files (`<pack>.zip.txt`).
If Modrinth has a newer release for the new version, ask before switching.

| Shader | Modrinth slug | Active |
|---|---|---|
| Complementary Reimagined | `complementary-reimagined` | yes |

## Resource packs
Only packs not bundled by Fabulously Optimized. (Its own: Chat Reporting Helper, Mod Menu Helper,
SodiumTranslations, Fast Better Grass.)

| Pack | Source | Notes |
|---|---|---|

## Settings
Copied from the previous instance's game folder. Only these files: copying all of `config/` would
overwrite the defaults a new Fabulously Optimized release ships.

| File | What it holds |
|---|---|
| `options.txt` | Keybinds, video, audio, chat settings |
| `config/iris.properties` | Which shader is active, shader on/off |
| `shaderpacks/*.txt` | Per-shader settings |
