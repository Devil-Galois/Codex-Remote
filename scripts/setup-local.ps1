[CmdletBinding()]
param(
  [string]$OutputDir = ".\local-generated"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$out = Join-Path $root $OutputDir
New-Item -ItemType Directory -Force -Path $out | Out-Null

Copy-Item -LiteralPath (Join-Path $root "templates\start.example.ps1") -Destination (Join-Path $out "start.ps1") -Force
Copy-Item -LiteralPath (Join-Path $root "templates\stop.example.ps1") -Destination (Join-Path $out "stop.ps1") -Force
Copy-Item -LiteralPath (Join-Path $root "templates\status.example.ps1") -Destination (Join-Path $out "status.ps1") -Force
Copy-Item -LiteralPath (Join-Path $root "templates\env.example") -Destination (Join-Path $out "env.example") -Force

Write-Host "Generated local templates:"
Write-Host "  $out\start.ps1"
Write-Host "  $out\stop.ps1"
Write-Host "  $out\status.ps1"
Write-Host "  $out\env.example"
Write-Host ""
Write-Host "Next steps:"
Write-Host "1. Set CODEX_REMOTE_TOKEN in your current PowerShell session."
Write-Host "2. Find your Windows Tailscale IP with: tailscale ip -4"
Write-Host "3. Run:"
Write-Host '   .\start.ps1 -BindHost "<WINDOWS_TAILSCALE_IP>" -WorkDir "<ABSOLUTE_PROJECT_DIRECTORY>"'
