# Codex Remote

A Tailscale-only mobile web UI for controlling a local Windows Codex App / Codex CLI session.

This project is designed for a private tailnet, not for public Internet exposure. It starts a local Node.js web server, launches or connects to `codex app-server`, and provides a browser UI for prompts, streamed output, approvals, command logs, diffs, workspaces, threads, and file upload.

## Features

- Mobile-first Codex-style chat UI.
- Password/token protected access.
- Tailscale-only binding by default.
- Prompt input and streamed response display.
- Approval accept/reject/cancel UI.
- Command log, event log, and diff views.
- Workspace and thread switching.
- Local directory browsing and folder creation.
- File upload from mobile browser into the selected working directory.

## Requirements

- Windows 10/11.
- Codex App or Codex CLI with `codex app-server` support.
- Node.js 20 or newer.
- npm.
- Git.
- Tailscale on both Windows and the phone.

## Quick Start

Clone this repository:

```powershell
git clone https://github.com/<YOUR_NAME>/Codex-Remote.git
cd Codex-Remote
```

Check the local environment:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\check-env.ps1
```

Install dependencies. This project currently uses only Node.js built-in modules, so this is mostly a metadata check:

```powershell
npm install
```

Set an access token for the current PowerShell session:

```powershell
$env:CODEX_REMOTE_TOKEN = "<LONG_RANDOM_TOKEN>"
```

Find the Windows Tailscale IPv4 address:

```powershell
tailscale ip -4
```

Start the server:

```powershell
.\start.ps1 -BindHost "<WINDOWS_TAILSCALE_IP>" -WorkDir "<ABSOLUTE_PROJECT_DIRECTORY>"
```

Open this URL on the phone browser while Tailscale is connected:

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

Use the token from `CODEX_REMOTE_TOKEN` to log in.

## Stop

```powershell
.\stop.ps1
```

## Status

```powershell
.\status.ps1 -BindHost "<WINDOWS_TAILSCALE_IP>"
```

## Security Rules

- Do not bind to `0.0.0.0`.
- Do not bind to a LAN IP or public IP.
- Use the Windows Tailscale IPv4 address from `tailscale ip -4`.
- Always set a long random access token.
- Do not commit `.runtime/`, `logs/`, `.env`, `local.env`, token files, or credentials.
- This project must not modify `~/.ssh`, `~/.codex`, Windows Credential Manager, or any token file.

## Repository Layout

```text
Codex-Remote/
  server.js
  package.json
  public/
    index.html
    login.html
    app.js
    styles.css
  scripts/
    check-env.ps1
    setup-local.ps1
  templates/
    start.example.ps1
    stop.example.ps1
    status.example.ps1
    env.example
  docs/
    windows-tailscale-codex.md
  start.ps1
  stop.ps1
  status.ps1
  SECURITY.md
```

## Detailed Guide

See [docs/windows-tailscale-codex.md](docs/windows-tailscale-codex.md).

## Current Limitations

- This is not remote desktop, SSH, or a messaging bot.
- It depends on the local Codex `app-server` protocol, which may change between Codex versions.
- Browser directory selection is implemented by server-side path browsing, not by native Windows Explorer UI.
- Phone file upload stores files in the selected working directory and refuses overwriting existing files.
