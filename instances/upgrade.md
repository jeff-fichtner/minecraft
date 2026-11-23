# Upgrading to a new Minecraft version

Steps for an agent when Jeff says "upgrade to <version>". Read [README.md](README.md) and
[extras.md](extras.md) first.

## 1. Check before anything changes
- Prism must be closed (`tasklist | grep -i prismlauncher` shows nothing). If it is open, ask Jeff to close it.
- Fabulously Optimized has a release for the target version:
  `https://api.modrinth.com/v2/project/fabulously-optimized/version?game_versions=["<version>"]`
- Every mod and shader in extras.md has a Fabric release for the target version
  (same endpoint with the mod's slug, plus `loaders=["fabric"]` for mods; `loaders=["iris"]` for shaders).
- Every mod under "Our own mods" in extras.md builds against the target version: update its
  Minecraft, Fabric Loader and Fabric API versions to the target and run its build.
- Report the result in one short list. If anything is missing, stop and ask Jeff whether to
  go ahead without it or wait.

## 2. Create the instance
Jeff creates it in Prism: Add Instance → Modrinth → Fabulously Optimized → the release for the
target version. Then he closes Prism. Find the new folder (newest `instance.cfg` whose
`ManagedPackName=Fabulously Optimized` and whose `mmc-pack.json` has the target version).

## 3. Carry over
Source is the current main instance (README's table); target is the new one. Copy, never move.
- Set `name=<version>` in the new `instance.cfg`.
- Copy the settings files listed in extras.md.
- Copy `shaderpacks/` (zips and their `.txt` settings).
- Copy the resource packs listed in extras.md.
- Download each mod in extras.md into `mods/`: the newest version for the target game version
  and Fabric, from the Modrinth API's `files[primary].url`. Check each file's `sha512` against the
  API's `hashes.sha512`.
- Deploy each of our own mods into the new instance (its build output jar into `mods/`).
- Ask Jeff which worlds to copy from the old instance. Copy them; the originals stay. A world
  opened in the new version is upgraded for good, so the old instance keeps the only
  old-version copy.

## 4. Verify
- `mods/` holds exactly Fabulously Optimized's files (from its `.mrpack` index) plus the extras and our own mods.
- Launch it: `prismlauncher.exe --launch "<folder>"` and watch `<game folder>/logs/latest.log`
  until the title screen loads (`Sound engine started`) or a crash. Read any crash report in
  `crash-reports/` and fix or report it.
- Hand Jeff only what needs eyes: shaders look right, keybinds work.

## 5. Tidy up
- Set `folder=` in [main-instance.properties](main-instance.properties) to the new instance's
  folder (`mc play` and `mc deploy` read it), and update README's instance table: new instance is Main.
- If more than three instances remain, list the oldest by last played (`lastLaunchTime` in
  `instance.cfg`), zip each into `archive/prism-<date>/`, verify each zip by extracting it and
  comparing checksums, then ask Jeff to confirm the delete list before deleting.
