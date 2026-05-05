[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$BindHost,

  [Parameter(Mandatory = $true)]
  [string]$WorkDir,

  [string]$Token = $env:CODEX_REMOTE_TOKEN,
  [int]$Port = 3147,
  [string]$Model = "",
  [ValidateSet("", "none", "minimal", "low", "medium", "high", "xhigh")]
  [string]$ReasoningEffort = "medium"
)

$ErrorActionPreference = "Stop"

if (-not $Token -or $Token.Length -lt 12) {
  throw "Set CODEX_REMOTE_TOKEN first. Use a long random token."
}

if ($BindHost -eq "0.0.0.0") {
  throw "Refusing to bind 0.0.0.0. Use your Windows Tailscale IPv4 address."
}

if (-not (Test-Path -LiteralPath $WorkDir -PathType Container)) {
  throw "WorkDir does not exist: $WorkDir"
}

$env:CODEX_REMOTE_TOKEN = $Token
$env:PORT = [string]$Port
$env:BIND_HOST = $BindHost
$env:CODEX_CWD = (Resolve-Path -LiteralPath $WorkDir).Path
$env:CODEX_MODEL = $Model
$env:CODEX_REASONING_EFFORT = $ReasoningEffort

Write-Host "Start your local Codex Remote server with these environment variables."
Write-Host "URL: http://$BindHost`:$Port"
Write-Host "WorkDir: $env:CODEX_CWD"
Write-Host ""
Write-Host "This template intentionally does not include application source code."
