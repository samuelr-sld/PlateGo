# Starts the PlateGo API (scanner/plates :8000 + AI gateway :8100) on this laptop's Tailscale address,
# so the phone reaches it from any network. Usage: powershell -ExecutionPolicy Bypass -File .\start-platego.ps1
# -NoApp: skip the Expo dev server for the phone app.
# -AiOnly: the scanner runs on the Raspberry Pi (deploy/pi), so start only the AI gateway here.
param([switch]$AiOnly, [switch]$NoApp)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = 'C:\Program Files\Tailscale\tailscale.exe' }
$ip = (& $ts ip -4 | Select-Object -First 1)
if ($ip -notlike '100.*') { throw 'Tailscale is not connected. Open the Tailscale app and sign in.' }

$py = Join-Path $PSScriptRoot 'venv\Scripts\python.exe'
if (-not $AiOnly) {
  $env:TESTBENCH_HOST = $ip
  Start-Process $py -ArgumentList '-m', 'testbench' -WorkingDirectory $PSScriptRoot
}
Start-Process $py -ArgumentList '-m', 'ai_gateway', '--host', $ip -WorkingDirectory $PSScriptRoot
if ($AiOnly) { Write-Host "PlateGo AI: http://${ip}:8100" } else { Write-Host "PlateGo API: scanner http://${ip}:8000  |  AI http://${ip}:8100" }

if (-not $NoApp) {
  # Expo Go on the phone reaches Metro over Tailscale, so the QR code carries the Tailscale address.
  $env:REACT_NATIVE_PACKAGER_HOSTNAME = $ip
  Start-Process cmd.exe -ArgumentList '/k', 'npx expo start --port 8081' -WorkingDirectory (Join-Path $PSScriptRoot 'DietaryApp')
  Write-Host "App (Expo): exp://${ip}:8081  (scan the QR in the Expo window)"
}
$tok = Join-Path $PSScriptRoot 'ai_gateway\.pairing_token'
Write-Host "Pairing token: $(if (Test-Path $tok) { (Get-Content $tok -Raw).Trim() } else { '(printed by the AI gateway on first start)' })"
