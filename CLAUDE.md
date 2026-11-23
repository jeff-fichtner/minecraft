# Minecraft project

See [README.md](README.md) for the layout.

- Prism Launcher instances: [instances/README.md](instances/README.md). When Jeff asks to upgrade
  to a new Minecraft version, follow [instances/upgrade.md](instances/upgrade.md).
- Our own mods: [mods/README.md](mods/README.md). `mc deploy <mod>` builds and installs one;
  `mc play` launches the main instance (`scripts/mc.ps1`, on the user PATH).
- Prism must be closed before changing anything under `%APPDATA%\PrismLauncher\instances\`.
- Never delete an instance without zipping it into `archive/`, verifying the zip, and Jeff
  confirming the list.
