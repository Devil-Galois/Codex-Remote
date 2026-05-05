# Security Notes

This project is intended for private Tailscale-only access.

Do not expose the Web UI to the public internet.

## Recommended binding

Use:

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

Avoid:

```text
http://0.0.0.0:3147
http://<LAN_IP>:3147
http://<PUBLIC_IP>:3147
```

## Token

Use a long random token or password. Do not commit it.

Good:

```powershell
$env:CODEX_REMOTE_TOKEN = "<LONG_RANDOM_TOKEN>"
```

Bad:

```powershell
git add .env
git add local.env
```

## Sensitive files

Never commit:

- `.runtime/`
- `logs/`
- `.env`
- `local.env`
- token files
- Codex credentials
- SSH keys
- Windows Credential Manager exports

## Approvals

Approval requests may execute commands or modify files on the Windows host.
Always inspect the command, cwd, and diff before accepting.
