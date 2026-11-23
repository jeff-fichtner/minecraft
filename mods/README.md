# Mods

Our own Fabric mods, one folder each. Each folder is a standalone Gradle project built from
Fabric's official template (https://github.com/FabricMC/fabric-example-mod).

## Requirements
- Java 25 JDK (Eclipse Temurin, installed with `winget install EclipseAdoptium.Temurin.25.JDK`).
  Gradle finds it through `JAVA_HOME`.

## Commands (run inside a mod's folder)
| Command | What it does |
|---|---|
| `.\gradlew build` | Compiles the mod into `build\libs\<mod>-<version>.jar` |
| `.\gradlew runClient` | Opens a bare test game (only Fabric API and this mod) |
| `.\gradlew deploy` | Builds, then copies the jar into the main Prism instance, removing earlier builds of the same mod |

`deploy` reads the main instance from [../instances/main-instance.properties](../instances/main-instance.properties)
and stops with an error if that file, its `folder=` value, or the instance's game folder is
missing. Restart the game to load a new build.

After deploying a mod for the first time, add it to "Our own mods" in
[../instances/extras.md](../instances/extras.md).

## Starting a new mod
Copy `ore-xray/` without its `build/` and `.gradle/` folders, then change: `rootProject.name` in
`settings.gradle`, `id`/`name`/`description`/entrypoints in `src/main/resources/fabric.mod.json`,
the lang file's folder under `src/main/resources/assets/`, and the Java package; replace its
code and tests with the new mod's. Every mod applies [deploy.gradle](deploy.gradle).

## Versions
`gradle.properties` holds the Minecraft, Fabric Loader, Loom and Fabric API versions. They
must match the main instance's Minecraft version; https://fabricmc.net/develop lists the
current set for each release.

## Mods here
| Folder | What it does |
|---|---|
| `ore-xray/` | Outlines ores through walls within 64 blocks; backslash toggles. Rarest ores drawn first, at most 4000 outlines. `.\gradlew test` runs its unit tests. |
