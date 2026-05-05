[CmdletBinding()]
param(
  [int]$Port = 3147,
  [string]$RuntimeDir = ".\.runtime"
)

$ErrorActionPreference = "Stop"

$pidFile = Join-Path $RuntimeDir "server.pid"

if (Test-Path -LiteralPath $pidFile -PathType Leaf) {
  $serverPid = (Get-Content -LiteralPath $pidFile -Raw).Trim()
  Write-Host "PID file: $serverPid"
} else {
  Write-Host "PID file: not found"
}

$listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  Select-Object LocalAddress, LocalPort, State, OwningProcess

if ($listeners) {
  $listeners | Format-Table -AutoSize
} else {
  Write-Host "No listener found on port $Port."
}
