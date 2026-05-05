# Windows + Tailscale + Codex Remote 配置教程

## 1. 安装前提

Windows 电脑需要：

- Codex App 或 Codex CLI
- Node.js 20+
- npm
- Git
- Tailscale

手机需要：

- Tailscale App
- 浏览器

Windows 和手机必须登录同一个 tailnet。

## 2. 检查环境

在 Windows PowerShell 执行：

```powershell
codex --version
codex app-server --help
node -v
npm -v
git --version
tailscale status
tailscale ip -4
```

如果 `tailscale` 不在 PATH，可以尝试：

```powershell
& "C:\Program Files\Tailscale\tailscale.exe" ip -4
```

## 3. 确认 Tailscale IP

执行：

```powershell
tailscale ip -4
```

得到：

```text
<WINDOWS_TAILSCALE_IP>
```

后续使用：

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

## 4. 设置访问 token

不要把 token 写入 Git。推荐只在当前 PowerShell 进程里设置：

```powershell
$env:CODEX_REMOTE_TOKEN = "<LONG_RANDOM_TOKEN>"
```

## 5. 指定 Codex 工作目录

示例：

```powershell
$workDir = "<ABSOLUTE_PROJECT_DIRECTORY>"
```

Codex 会在这个目录下读写文件、执行命令和产生 diff。

## 6. 启动 Web UI

示例：

```powershell
.\start.ps1 -BindHost "<WINDOWS_TAILSCALE_IP>" -WorkDir "<ABSOLUTE_PROJECT_DIRECTORY>"
```

手机浏览器打开：

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

## 7. 确认没有公网暴露

执行：

```powershell
Get-NetTCPConnection -LocalPort 3147 | Select-Object LocalAddress,LocalPort,State,OwningProcess
```

`LocalAddress` 应该是 Tailscale IP，例如：

```text
<WINDOWS_TAILSCALE_IP>
```

不要是：

```text
0.0.0.0
192.168.x.x
10.x.x.x
公网 IP
```

## 8. 停止服务

```powershell
.\stop.ps1
```

## 9. 常见问题

### iPhone 打开 Tailscale 后其他 VPN 断开

这是 iOS 的常见限制。多数情况下 iOS 同时只允许一个系统级 VPN 配置处于活动状态。

### 手机打不开页面

检查：

```powershell
tailscale status
tailscale ip -4
Get-NetTCPConnection -LocalPort 3147
```

### approval 点错风险

不要盲点 accept。先检查：

- command
- cwd
- diff
- reason

### Codex 登录失效

在 Windows 本机重新打开 Codex App 或 Codex CLI 登录。
