[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"

function Run-Check {
  param(
    [string]$Name,
    [scriptblock]$Command
  )
  Write-Host "== $Name =="
  try {
    & $Command
  } catch {
    Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Yellow
  }
  Write-Host ""
}

Run-Check "codex --version" { codex --version }
Run-Check "codex app-server --help" { codex app-server --help | Select-Object -First 20 }
Run-Check "node -v" { node -v }
Run-Check "npm -v" { npm -v }
Run-Check "git --version" { git --version }
Run-Check "tailscale status" { tailscale status }
Run-Check "tailscale ip -4" { tailscale ip -4 }

Write-Host "If tailscale is not found, try:"
Write-Host '& "C:\Program Files\Tailscale\tailscale.exe" ip -4'
