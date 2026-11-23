# Starts the local Paper test server. Adjust -Xmx to taste.
Set-Location $PSScriptRoot
if (-not (Test-Path .\paper.jar)) { Write-Error "paper.jar not found - see README.md"; exit 1 }
if (-not (Test-Path .\eula.txt))  { Write-Error "eula.txt not found - copy eula.txt.example after reading the EULA"; exit 1 }
java -Xms2G -Xmx4G -jar paper.jar --nogui
