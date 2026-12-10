# Start HomeScreen fullscreen in Brave on Windows.
#
#   powershell -ExecutionPolicy Bypass -File scripts\launch-brave.ps1          kiosk mode
#   powershell -ExecutionPolicy Bypass -File scripts\launch-brave.ps1 -Setup   normal window, to change Shields settings
#
# Set $env:HOMESCREEN_URL to use a hosted copy instead of the local server.
param([switch]$Setup)
$ErrorActionPreference = 'Stop'

$Root    = Split-Path -Parent $PSScriptRoot
$Port    = if ($env:HOMESCREEN_PORT) { $env:HOMESCREEN_PORT } else { 8787 }
$Url     = if ($env:HOMESCREEN_URL) { $env:HOMESCREEN_URL } else { "http://localhost:$Port/" }
$BraveProfile = Join-Path $env:LOCALAPPDATA 'HomeScreen\BraveProfile'

$Brave = @(
  "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe",
  "${env:ProgramFiles(x86)}\BraveSoftware\Brave-Browser\Application\brave.exe",
  "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Brave) { throw 'Brave not found. Install it from https://brave.com/download/' }

if (-not $env:HOMESCREEN_URL) {
  $py = Get-Command py, python3, python -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $py) { throw 'Python is needed for the local server (https://www.python.org/downloads/), or set HOMESCREEN_URL to a hosted copy.' }
  Start-Process -WindowStyle Hidden -FilePath $py.Source -ArgumentList "`"$Root\scripts\serve.py`" $Port"
  Start-Sleep -Milliseconds 700
}

$flags = @("--user-data-dir=`"$BraveProfile`"", '--no-first-run', '--no-default-browser-check',
           '--autoplay-policy=no-user-gesture-required', '--disable-session-crashed-bubble')
if ($Setup) {
  Start-Process $Brave ($flags + @($Url, 'brave://settings/shields', 'brave://settings/shields/filters'))
} else {
  Start-Process $Brave ($flags + @('--kiosk', $Url))
}
