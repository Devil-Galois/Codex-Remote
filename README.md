# Codex Remote Setup Guide

一个面向 Windows + Tailscale + Codex App / Codex CLI 的本机远程控制配置教程。

目标是让手机浏览器通过 Tailscale 访问 Windows 电脑上的本地 Codex Web UI，例如：

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

这个仓库只提供通用教程和辅助脚本，不包含任何个人路径、Tailscale IP、访问 token、日志、Codex 配置或凭据文件。

## 适用场景

- Windows 电脑已经安装 Codex App 或 Codex CLI。
- Windows 和手机都加入同一个 Tailscale tailnet。
- 只希望通过 Tailscale 访问，不希望公网暴露。
- 希望用手机浏览器发送 prompt、查看输出、approval、命令日志和 diff。

## 快速开始

1. 克隆仓库：

```powershell
git clone https://github.com/<YOUR_NAME>/Codex-Remote.git
cd Codex-Remote
```

2. 检查环境：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\check-env.ps1
```

3. 生成本地启动模板：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-local.ps1
```

4. 按脚本输出修改生成的本地配置，然后启动你的 Codex Remote Web UI。

## 必须检查的命令

```powershell
codex --version
codex app-server --help
node -v
npm -v
git --version
tailscale status
tailscale ip -4
```

如果 `tailscale ip -4` 输出类似：

```text
<WINDOWS_TAILSCALE_IP>
```

手机浏览器访问：

```text
http://<WINDOWS_TAILSCALE_IP>:3147
```

## 安全原则

- 不要绑定 `0.0.0.0`。
- 不要绑定局域网 IP 或公网 IP。
- 推荐只绑定 Windows 的 Tailscale IPv4 地址。
- 必须设置访问 token，且长度至少 12 位，建议 20 位以上。
- 不要把 token 写入 Git。
- 不要提交 `.runtime/`、`logs/`、`.env`、`local.env`。
- 不要修改 `~/.ssh`、`~/.codex`、Windows Credential Manager 或任何凭据文件。

## 推荐目录结构

```text
Codex-Remote/
  README.md
  SECURITY.md
  docs/
    windows-tailscale-codex.md
  scripts/
    check-env.ps1
    setup-local.ps1
  templates/
    start.example.ps1
    stop.example.ps1
    status.example.ps1
    env.example
```

## 当前不包含什么

- 不包含你的个人 Codex 会话。
- 不包含你的 Tailscale IP。
- 不包含你的访问 token。
- 不包含你的 Windows 用户名。
- 不包含你的项目目录路径。
- 不包含任何日志、运行时状态或 credentials。

## 详细教程

见 [docs/windows-tailscale-codex.md](docs/windows-tailscale-codex.md)。
