[CmdletBinding()]
param(
  [string]$Token = $env:CODEX_REMOTE_TOKEN,
  [int]$Port = 3147,
  [string]$BindHost = "",
  [string]$CodexBin = "",
  [string]$WorkDir = "",
  [string]$Model = "",
  [ValidateSet("", "none", "minimal", "low", "medium", "high", "xhigh")]
  [string]$ReasoningEffort = "",
  [switch]$AllowLocalhostFallback
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Runtime = Join-Path $Root ".runtime"
$LogDir = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $Runtime, $LogDir | Out-Null

function Find-TailscaleExe {
  $cmd = Get-Command tailscale -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $candidates = @(
    "$env:ProgramFiles\Tailscale\tailscale.exe",
    "$env:LOCALAPPDATA\Tailscale\tailscale.exe"
  )
  foreach ($p in $candidates) {
    if (Test-Path $p) { return $p }
  }
  return $null
}

function Find-CodexExe {
  param([string]$Explicit)
  if ($Explicit) { return $Explicit }
  $extensionRoots = @(
    "$env:USERPROFILE\.vscode\extensions",
    "$env:USERPROFILE\.cursor\extensions"
  )
  foreach ($root in $extensionRoots) {
    if (Test-Path $root) {
      $candidate = Get-ChildItem $root -Directory -Filter "openai.chatgpt-*" -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName "bin\windows-x86_64\codex.exe" } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1
      if ($candidate) { return $candidate }
    }
  }
  $cmd = Get-Command codex -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw "Cannot find codex in PATH. Start Codex CLI/App shell first or pass -CodexBin."
}

if (-not $Token) {
  $secure = Read-Host "Codex Remote access token" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $Token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
if (-not $Token -or $Token.Length -lt 12) {
  throw "Token is required and should be at least 12 characters."
}

if (-not $WorkDir) {
  $WorkDir = $Root
}
$WorkDir = [System.IO.Path]::GetFullPath((Resolve-Path -LiteralPath $WorkDir -ErrorAction Stop).Path)
if (-not (Test-Path -LiteralPath $WorkDir -PathType Container)) {
  throw "WorkDir must be an existing directory: $WorkDir"
}

if (-not $BindHost) {
  $tailscale = Find-TailscaleExe
  if ($tailscale) {
    $BindHost = (& $tailscale ip -4 | Select-Object -First 1).Trim()
  }
  if (-not $BindHost -and $AllowLocalhostFallback) {
    $BindHost = "127.0.0.1"
  }
  if (-not $BindHost) {
    throw "Cannot determine Tailscale IPv4. Install Tailscale, add it to PATH, or pass -BindHost <tailscale-ip>. Refusing to bind LAN/public interfaces."
  }
}

if ($BindHost -notmatch '^(100\.|fd7a:|127\.)') {
  throw "BindHost '$BindHost' does not look like a Tailscale 100.x address. Pass the Tailscale IPv4 from 'tailscale ip -4'."
}

$existingPidPath = Join-Path $Runtime "server.pid"
if (Test-Path $existingPidPath) {
  $existingPid = Get-Content $existingPidPath -ErrorAction SilentlyContinue
  if ($existingPid -and (Get-Process -Id ([int]$existingPid) -ErrorAction SilentlyContinue)) {
    throw "Server already appears to be running with PID $existingPid. Use .\stop.ps1 first."
  }
}

$node = (Get-Command node -ErrorAction Stop).Source
$codex = Find-CodexExe $CodexBin
$envBlock = @{
  "CODEX_REMOTE_TOKEN" = $Token
  "PORT" = [string]$Port
  "BIND_HOST" = $BindHost
  "CODEX_BIN" = $codex
  "CODEX_CWD" = $WorkDir
  "CODEX_MODEL" = $Model
  "CODEX_REASONING_EFFORT" = $ReasoningEffort
  "CODEX_DISABLE_APPS" = "1"
}

foreach ($k in $envBlock.Keys) { Set-Item -Path "Env:$k" -Value $envBlock[$k] }
$proc = Start-Process -FilePath $node -ArgumentList "server.js" -WorkingDirectory $Root -WindowStyle Hidden -PassThru
Set-Content -Path $existingPidPath -Value $proc.Id -Encoding ASCII

"Started Codex Remote Local"
"PID: $($proc.Id)"
"URL: http://${BindHost}:$Port"
"Codex work dir: $WorkDir"
if ($Model) { "Default model: $Model" }
if ($ReasoningEffort) { "Default reasoning effort: $ReasoningEffort" }
"Logs: $LogDir"
"If startup fails, run .\status.ps1 and inspect logs\server.log plus logs\app-server.stderr.log."
