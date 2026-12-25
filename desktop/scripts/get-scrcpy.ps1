# Downloads the official scrcpy binary (GPL-3.0, separate program by Genymobile)
# into desktop\resources\scrcpy for the Phase 3 mirroring transport.
# scrcpy is NOT part of DroidLink's code; see https://github.com/Genymobile/scrcpy
$ErrorActionPreference = "Stop"
$version = "v5.2"
$url = "https://github.com/Genymobile/scrcpy/releases/download/$version/scrcpy-win64-$version.zip"
$zip = Join-Path $env:TEMP "scrcpy-$version.zip"
$dest = Join-Path $PSScriptRoot "..\resources\scrcpy"
New-Item -ItemType Directory -Force $dest | Out-Null
Invoke-WebRequest $url -OutFile $zip
$tmp = Join-Path $env:TEMP "scrcpy-x-$version"
Expand-Archive $zip -DestinationPath $tmp -Force
Copy-Item "$tmp\scrcpy-win64-$version\*" $dest -Recurse -Force
& "$dest\scrcpy.exe" --version
Write-Host "scrcpy $version installed to $dest"
