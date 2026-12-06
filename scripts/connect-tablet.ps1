# Connects the tablet over Wireless debugging and forwards the companion port to it.
#
#   powershell -ExecutionPolicy Bypass -File scripts\connect-tablet.ps1 -Address 192.168.137.166:41234
#
# -Address is the "IP address & Port" shown on the tablet under Settings > Developer options >
# Wireless debugging (the port changes each time Wireless debugging is switched on).
# Without -Address the script looks for the tablet on the network (mDNS) and, failing that, asks.
# The tablet must have been paired once with:  adb pair <ip>:<pairing port> <6-digit code>
#
# Afterwards the app on the tablet reaches VS Code at 127.0.0.1:47615 through the encrypted adb link.
param(
  [string]$Address = '',
  [int]$Port = 47615
)
$ErrorActionPreference = 'Stop'
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path $adb)) { Write-Host "adb not found at $adb (install Android SDK platform-tools)."; exit 1 }

function Get-TabletSerial {
  # Wireless serials are "ip:port" or "adb-<serial>-xxxx._adb-tls-connect._tcp". Only the tablet model counts.
  # A wireless connection is preferred over USB so the forward survives unplugging the cable.
  $usb = $null
  foreach ($line in (& $adb devices -l)) {
    if ($line -match '^(\S+)\s+device\s.*model:SM[_-]X216B') {
      $found = $Matches[1]
      if ($found -match ':|_adb-tls-connect') { return $found }
      if (-not $usb) { $usb = $found }
    }
  }
  if ($Address) { return $null }   # an address was given: connect to it rather than settle for USB
  return $usb
}

$serial = Get-TabletSerial
if (-not $serial) {
  if (-not $Address) {
    foreach ($line in (& $adb mdns services)) {
      if ($line -match '_adb-tls-connect\._tcp\.?\s+(\d+\.\d+\.\d+\.\d+:\d+)') { $Address = $Matches[1]; break }
    }
  }
  if (-not $Address) {
    $Address = Read-Host 'Tablet "IP address & Port" from Wireless debugging (for example 192.168.137.166:41234)'
  }
  if ($Address -notmatch '^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$') { Write-Host "Not an IP:port: $Address"; exit 1 }
  Write-Host "Connecting to $Address ..."
  & $adb connect $Address | Write-Host
  Start-Sleep -Seconds 1
  $serial = Get-TabletSerial
}
if (-not $serial) {
  Write-Host 'Tablet not connected. Check that Wireless debugging is on, the tablet and laptop are on the same network,'
  Write-Host 'the port matches the Wireless debugging screen, and that this laptop was paired once (adb pair).'
  exit 1
}

& $adb -s $serial reverse "tcp:$Port" "tcp:$Port" | Out-Null
$list = (& $adb -s $serial reverse --list) -join "`n"
if ($list -match "tcp:$Port\s+tcp:$Port") {
  Write-Host "Connected: $serial. In the app, use address 127.0.0.1:$Port."
  exit 0
}
Write-Host "Connected to $serial, but the port forward failed:"
Write-Host $list
exit 1
