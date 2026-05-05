[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Runtime = Join-Path $Root ".runtime"
$pidFiles = @(
  (Join-Path $Runtime "server.pid"),
  (Join-Path $Runtime "codex-app-server.pid")
)

foreach ($file in $pidFiles) {
  if (-not (Test-Path $file)) { continue }
  $raw = Get-Content $file -ErrorAction SilentlyContinue
  if (-not $raw) { continue }
  $id = [int]$raw
  $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($proc) {
    Stop-Process -Id $id -Force
    "Stopped PID $id"
  }
  Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
}

"Stopped Codex Remote Local."
