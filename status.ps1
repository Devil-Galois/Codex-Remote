[CmdletBinding()]
param(
  [int]$Port = 3147,
  [string]$BindHost = ""
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Runtime = Join-Path $Root ".runtime"
$serverPidPath = Join-Path $Runtime "server.pid"
$appPidPath = Join-Path $Runtime "codex-app-server.pid"

function Show-Pid {
  param([string]$Label, [string]$Path)
  if (-not (Test-Path $Path)) {
    "$Label PID: none"
    return
  }
  $raw = Get-Content $Path -ErrorAction SilentlyContinue
  if (-not $raw) {
    "$Label PID: empty"
    return
  }
  $proc = Get-Process -Id ([int]$raw) -ErrorAction SilentlyContinue
  if ($proc) { "$Label PID: $raw running ($($proc.ProcessName))" }
  else { "$Label PID: $raw not running" }
}

Show-Pid "Web server" $serverPidPath
Show-Pid "Codex app-server" $appPidPath

if (-not $BindHost) {
  $BindHost = "127.0.0.1"
}

try {
  $health = Invoke-RestMethod -Uri "http://${BindHost}:$Port/health" -TimeoutSec 2
  "Health: $($health | ConvertTo-Json -Compress)"
} catch {
  "Health: unavailable at http://${BindHost}:$Port/health"
}

"Recent server log:"
$log = Join-Path $Root "logs\server.log"
if (Test-Path $log) { Get-Content $log -Tail 8 } else { "No server log yet." }
