# Instances

How the Minecraft instances in Prism Launcher are organised, and how they move to a new version.

## The system
- **Base:** every instance is a Fabulously Optimized (Modrinth) install. Its maintainers handle
  version updates; this project keeps only what is added on top.
- **Additions:** [extras.md](extras.md) lists the mods, shaders, resource packs and settings
  that are not part of Fabulously Optimized and follow every upgrade.
- **Upgrading:** an agent follows [upgrade.md](upgrade.md) when asked to "upgrade to <version>".
- **Naming:** an instance's display name is its Minecraft version (`26.3`), one main instance
  per version. Prism's folder names (`Fabulously Optimized(7)`) are left as Prism made them;
  the folder name is the instance ID for `prismlauncher --launch`.
- **Keeping old versions:** the three most recently played instances stay in Prism. Anything
  older is zipped into `archive/` (gitignored, local to this PC), verified against the
  original, and deleted only after Jeff confirms the list.

## Where things live (this PC)
| What | Path |
|---|---|
| Prism instances | `%APPDATA%\PrismLauncher\instances\` |
| Prism executable | `%LOCALAPPDATA%\Programs\PrismLauncher\prismlauncher.exe` |
| Game folder inside an instance | `<instance>\.minecraft\` or `<instance>\minecraft\` (Prism uses either; check which exists) |
| Archived instances | `archive\prism-<date>\<folder>--<name>.zip` in this project |

## Current instances
| Name | Version | Folder | Notes |
|---|---|---|---|
| 26.3 | 26.3, Fabulously Optimized 15.0.0-beta.4 | `Fabulously Optimized(7)` | Main. All extras from extras.md. Has a copy of Baby Girl's world. Complementary r5.10 and r5.2.2. |
| 26.2 | 26.2, Fabulously Optimized 14.0.0-alpha.4 | `Fabulously Optimized(6)` | Has FallingTree. |
| 1.21.10 | 1.21.10, Fabulously Optimized 11.1.0-beta.8 (CurseForge) | `Fabulously Optimized(5)` | Original Baby Girl's world. |
| 1.21.7 | 1.21.7, Fabulously Optimized 10.1.0-alpha.3 | `Fabulously Optimized(3)` | LRR Addition world; Freecam, X-ray (disabled). |

Archived on 2026-11-22 (`archive/prism-2026-11-22/`): 1.21, an empty 26.3, complimentary-reimagined-1.21,
extr-1.21.4, extr-1.21.5-needs-xray, fab opt modrinth, lux-noble-1.21.1.
