# `mc`: launch the main Minecraft instance and deploy our own mods.
# Run through mc.cmd, which sits on the user PATH.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Show-Usage
{
    @'
Usage:
  mc play [world]     Launch the main instance through Prism, optionally straight into a world
  mc deploy <mod>     Build a mod from mods\<mod> and copy it into the main instance
  mc mods             List our own mods
  mc worlds           List the main instance's worlds
  mc where            Show the main instance's folder
'@
}

function Get-MainInstance
{
    $file = Join-Path $root 'instances\main-instance.properties'
    if (-not (Test-Path $file)) { throw "Missing $file (it names the main Prism instance folder)" }
    $line = Get-Content $file | Where-Object { $_ -match '^\s*folder\s*=' } | Select-Object -First 1
    $folder = if ($line) { ($line -split '=', 2)[1].Trim() } else { '' }
    if (-not $folder) { throw "$file has no 'folder=' value" }
    if (-not $env:APPDATA) { throw 'APPDATA is not set; cannot find the Prism instances folder' }

    $dir = Join-Path $env:APPDATA "PrismLauncher\instances\$folder"
    $game = @('.minecraft', 'minecraft') | ForEach-Object { Join-Path $dir $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $game) { throw "No game folder (.minecraft or minecraft) in $dir" }
    [pscustomobject]@{ Folder = $folder; Dir = $dir; Game = $game }
}

function Get-Prism
{
    if (-not $env:LOCALAPPDATA) { throw 'LOCALAPPDATA is not set; cannot find Prism Launcher' }
    $exe = Join-Path $env:LOCALAPPDATA 'Programs\PrismLauncher\prismlauncher.exe'
    if (-not (Test-Path $exe)) { throw "Prism Launcher not found at $exe" }
    $exe
}

$command = if ($args.Count -gt 0) { $args[0] } else { '' }
$rest = @($args | Select-Object -Skip 1)

switch ($command)
{
    'play'
    {
        $main = Get-MainInstance
        $launch = @('--launch', "`"$($main.Folder)`"")
        if ($rest.Count -gt 0)
        {
            $world = $rest -join ' '
            if (-not (Test-Path (Join-Path $main.Game "saves\$world")))
            {
                throw "No world named '$world' in the main instance. Run 'mc worlds' to list them."
            }
            $launch += @('--world', "`"$world`"")
        }
        Start-Process -FilePath (Get-Prism) -ArgumentList $launch
        Write-Host "Launching $($main.Folder)$(if ($world) { " into '$world'" })"
    }
    'deploy'
    {
        if ($rest.Count -ne 1) { throw "Usage: mc deploy <mod>. Run 'mc mods' to list them." }
        $modDir = Join-Path $root "mods\$($rest[0])"
        if (-not (Test-Path (Join-Path $modDir 'gradlew.bat'))) { throw "No mod project at $modDir" }
        Push-Location $modDir
        try
        {
            & .\gradlew.bat deploy --console=plain
            if ($LASTEXITCODE -ne 0) { throw "Deploy failed (exit $LASTEXITCODE)" }
        }
        finally
        {
            Pop-Location
        }
    }
    'mods'
    {
        Get-ChildItem (Join-Path $root 'mods') -Directory |
            Where-Object { Test-Path (Join-Path $_.FullName 'gradlew.bat') } |
            ForEach-Object { $_.Name }
    }
    'worlds'
    {
        $main = Get-MainInstance
        Get-ChildItem (Join-Path $main.Game 'saves') -Directory | ForEach-Object { $_.Name }
    }
    'where'
    {
        (Get-MainInstance).Dir
    }
    { $_ -in @('', 'help', '-h', '--help') }
    {
        Show-Usage
    }
    default
    {
        Show-Usage
        throw "Unknown command '$command'"
    }
}
