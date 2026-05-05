[CmdletBinding()]
param(
  [string]$RuntimeDir = ".\.runtime"
)

$ErrorActionPreference = "Stop"

$pidFile = Join-Path $RuntimeDir "server.pid"

if (-not (Test-Path -LiteralPath $pidFile -PathType Leaf)) {
  Write-Host "No PID file found: $pidFile"
  exit 0
}

$serverPid = (Get-Content -LiteralPath $pidFile -Raw).Trim()
if (-not $serverPid) {
  Write-Host "PID file is empty: $pidFile"
  exit 0
}

$process = Get-Process -Id ([int]$serverPid) -ErrorAction SilentlyContinue
if (-not $process) {
  Write-Host "Process is not running: $serverPid"
  Remove-Item -LiteralPath $pidFile -Force
  exit 0
}

Stop-Process -Id $process.Id
Remove-Item -LiteralPath $pidFile -Force
Write-Host "Stopped process: $($process.Id)"
