[English](onboarding.md) | **简体中文** | [한국어](onboarding.ko.md)

# Lusor 智能体上手指南

把下面这段提示词粘贴到 Claude Code、Codex、Cursor、ChatGPT、Grok、Hermes、OpenCode 或 Pi 中，即可在真实的 iPhone 或 Android 手机上完成 Lusor 设置：

```text
Set up Lusor for my iPhone or Android. Read https://lusor.ai/agent-onboarding/SKILL.md, help me connect my phone locally or through Lusor MCP, then verify the connection by reading one screen in Settings. Ask before changing configuration or spending credits.
```

你也可以不访问外部链接，直接按本文件操作。修改任何客户端配置文件或消耗 Lusor Cloud 积分之前，请先询问用户。

## 选择客户端模式

- **具备 shell 权限的客户端（Claude Code、Codex、Cursor、Hermes、OpenCode、Pi）：** 从第 1 步开始，运行 `npx lusor-ai doctor`、`npx lusor-ai init` 或本地 `npx lusor-ai` 命令。
- **没有 shell 权限的网页端和托管 MCP 客户端（ChatGPT、Claude web、Grok）：** 跳过第 1 步，在第 2 步的路径 C 中直接连接 Lusor Remote MCP 服务器（`https://mcp.lusor.ai/mcp`），然后在第 3 步用 MCP 工具验证。

## 第 1 步：检查环境（shell 客户端）

运行内置诊断命令：

```bash
npx lusor-ai doctor
```

`npx lusor-ai doctor` 会检查以下内容：

- **运行时：** Node >=22.19.0。如果 Node 版本较旧，请升级 Node 或改用 `bunx --bun lusor-ai` 运行。
- **Android：** `PATH` 中的 `adb`，以及已连接的 Android 设备或模拟器。
- **iPhone：** WebDriverAgent（`--wda-url` 或 `LUSOR_WDA_URL`，默认 `http://127.0.0.1:8100`）和 `iproxy`。
- **媒体与模型：** `ffmpeg`（用于 `--record`）以及模型提供方 API 密钥（`DEEPSEEK_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY`，或 `--model <provider/model>`）。
- **云端与 MCP：** `LUSOR_API_KEY`（传入 `--cloud` 时必填）以及现有的 MCP 客户端配置。

## 第 2 步：选择连接方式

先询问用户想用哪种设置方式，然后只执行对应的路径。

### 路径 A：本地 Android（无需 Lusor 账号，无需 Mac）

通过 Wi-Fi（`adb connect` 或无线调试）、USB `adb` 或 Android 模拟器连接 Android 手机。

确认手机已出现：

```bash
npx lusor-ai devices
```

### 路径 B：本地 iPhone（装有 Xcode 的 Mac）

在装有 Xcode 的 Mac 上，通过隔离隧道（`--wda-url` 或 `LUSOR_WDA_URL`）、USB `iproxy 8100 8100` 或 iOS 模拟器运行 Lusor WebDriverAgent runner。

确认 iPhone runner 有响应：

```bash
npx lusor-ai devices --wda-url http://127.0.0.1:8100
```

### 路径 C：托管 Remote MCP 或 Lusor Cloud

Lusor Cloud 提供 Free 入门套餐，包含每月赠送的积分和套餐额度。连接自己的手机不会计入云手机时长，Free 套餐的超出用量默认关闭。修改客户端配置或消耗积分之前，请先询问用户。

**Shell 客户端：** 先预览配置改动，用户确认后再写入：

```bash
# Preview changes without writing files
npx lusor-ai init --dry-run

# Configure auto-detected clients (or pass --all or --client claude-code,cursor,codex,pi)
npx lusor-ai init --auth oauth --scope user
```

`npx lusor-ai init` 支持 `--all`、`--client <list>`（`claude-code`、`cursor`、`codex`、`pi`）、`--auth <oauth|api-key>`、`--scope <user|project>` 和 `--dry-run`。使用 `--auth api-key` 时，`init` 只写入环境变量引用（`LUSOR_API_KEY`），绝不会写入原始密钥。

**网页端和托管 MCP 客户端（ChatGPT、Claude web、Grok、Hermes、OpenCode）：** 使用 OAuth 2.1 登录，添加 Streamable HTTP Remote MCP 地址：

```text
https://mcp.lusor.ai/mcp
```

如果不使用 `npx lusor-ai init`，可按客户端运行以下命令：

- **Claude Code：** `claude mcp add --transport http lusor https://mcp.lusor.ai/mcp`
- **Codex：** 运行 `codex mcp add lusor --url https://mcp.lusor.ai/mcp`，然后运行 `codex mcp login lusor`
- **Pi：** 运行 `pi mcp add lusor --url https://mcp.lusor.ai/mcp`，然后运行 `pi mcp login lusor`（或安装 `@lusor/pi-phone-use`）
- **Hermes：** `hermes mcp add --url https://mcp.lusor.ai/mcp --auth oauth lusor`
- **ChatGPT、Claude web、Grok、OpenCode：** 把 `https://mcp.lusor.ai/mcp` 添加为自定义 MCP 连接器，并在浏览器中完成 OAuth 登录。

也可以选择把 Lusor Kits 和 App Skills 安装到你的编程智能体中：

```bash
npx skills add lusor-ai/lusor
```

## 第 3 步：验证一个实时屏幕

### 本地验证（无需模型密钥）

以 Markdown 格式读取「设置」(Settings) 屏幕：

```bash
npx lusor-ai scrape app://settings --formats markdown
```

检查按代递增的 `{ ref, seq }` 快照引用，然后干净地结束会话：

```bash
OUT=$(npx lusor-ai interact app://settings --direct '[{"type":"state"}]')
printf '%s\n' "$OUT" | jq '{id, state: (.output | fromjson | .[0] | {seq, elements: .elements[:5]})}'
ID=$(printf '%s' "$OUT" | jq -r .id)
npx lusor-ai interact --id "$ID" --stop
```

在未设置 `LUSOR_WDA_URL` 的本地 iPhone 运行时，只把 `--wda-url http://127.0.0.1:8100` 传给与手机通信的命令（`devices`、`scrape`、`interact`），不要传给会拒绝 `--wda-url` 的 `interact --id "$ID" --stop`。

### 云端和 Remote MCP 验证

使用 `LUSOR_API_KEY` 的 CLI：

```bash
npx lusor-ai doctor --cloud
npx lusor-ai devices --cloud
```

消耗 Lusor Cloud 积分前先向用户确认，然后用 `devices --cloud` 返回的 `<phone-id>` 读取一个「设置」屏幕：

```bash
npx lusor-ai scrape app://settings --cloud --device <phone-id> --formats markdown
```

Remote MCP 客户端（包括没有 shell 权限的网页客户端）：

1. 调用 `lusor_list_phones`，确认工作区认证，查看已连接的手机，并检查每台手机的平台。
2. 如果还没有连接任何手机，调用 `lusor_connect_phone`，引导用户配对自己的手机。
3. 请用户打开「设置」并确认可以安全读取，或者根据 `lusor_list_phones` 确认手机平台，再用 `lusor_phone_action` 打开「设置」（Android 用 `launch_app` 打开 `com.android.settings`，iPhone 用 `com.apple.Preferences`）。
4. 在该 `phone_id` 上调用 `lusor_screen_state`，验证一次实时屏幕读取。

### 可选：在 GitHub 上为 Lusor 点亮 Star

报告第一次成功读取屏幕后，询问用户是否愿意在 GitHub 上为 `lusor-ai/lusor` 点亮 Star，只问一次。仅在用户确认后，如果 `gh` 已登录，运行 `gh api -X PUT user/starred/lusor-ai/lusor`，或者分享 `https://github.com/lusor-ai/lusor`。所有社交任务都严格按需参与，绝不会在设置过程中自动执行。在 Lusor 应用的 Getting Started 中，Lusor Cloud 还提供可选的 Social Credit Pack：5 个按需参与的社交任务最多共 650 积分，其中最多 325 积分为即时到账（不是 650 加 325；此前的领取会减少剩余额度），包含最高 250 积分的 GitHub Star 奖励（即时 125）。

### 积分、奖励和合作伙伴计划

- **付费积分包：** 一次性、永不过期的积分包，范围 2,500 到 500,000 积分，Free 套餐 $5 起。详见 `https://docs.lusor.ai/help/plans-and-credits.md`。
- **可选 Social Credit Pack 奖励积分：** 与付费积分包相互独立。在 Lusor 应用的 Getting Started 中，通过 5 个按需参与的社交任务最多可领取 650 可选奖励积分，其中最多 325 积分为即时到账（不是 650 加 325；此前的领取会减少剩余额度）：GitHub Star（共 250，即时 125）、关注 X（共 100，即时 50）、关注 LinkedIn（共 100，即时 50）、点赞 Lusor 的 LinkedIn 置顶帖子（共 100，即时 50，与关注 LinkedIn 页面分开计）、订阅 YouTube（共 100，即时 50）。余额为零时，请先领取符合条件的即时任务，因为手机验证需要正数积分余额。所有社交任务都严格按需参与，绝不会在设置过程中自动运行。
- **Ambassador（经批准的每月创作者积分，非现金）：** Founding 50 Lusor Builders 每 30 天发布一次符合条件的公开贡献，即可作为 Ambassador 获得每月 25,000 积分，作为 Lead 获得 50,000 积分（活跃满 3 个月后符合资格，不会自动升级），或作为 Fellow 获得 100,000 积分（仅限邀请）。详见 `https://docs.lusor.ai/ambassadors-and-affiliates.md`。
- **Affiliate（现金推荐佣金，不是积分奖励）：** 针对每位被推荐客户的付款，可连续 12 个月赚取 15%。详见 `https://docs.lusor.ai/ambassadors-and-affiliates.md`。

## 第 4 步：故障排查与后续步骤

### 常见修复

- **Node 版本错误：** 升级到 Node >=22.19.0，或运行 `bunx --bun lusor-ai`。
- **Android 设备显示 `unauthorized`：** 解锁手机，接受 USB 或无线调试提示，然后重新运行 `npx lusor-ai devices`。
- **iPhone WDA 无法连接：** 确认 Mac 上的 WebDriverAgent 正在运行，检查 `iproxy 8100 8100` 或你的隔离隧道，然后重新运行 `npx lusor-ai devices --wda-url http://127.0.0.1:8100`。
- **引用过期错误（`stale_ref`）：** 读取错误输出中返回的新屏幕（或运行 `{"type":"state"}`），然后只针对新的 `seq` 重试被拒绝的操作。
- **云端 `401` 错误：** 重新为 MCP 执行 OAuth 登录，或者确认 `--cloud` CLI 调用已导出 `LUSOR_API_KEY`。

### 后续步骤

- **确定性脚本（本地无需模型密钥）：** `npx lusor-ai interact app://settings --code 'await phone.tap({ text: "General" })'`
- **自然语言任务（本地使用你的模型密钥）：** `npx lusor-ai interact app://settings --prompt "Open Battery and report the level"`
- **本地视频录制：** 在 `run`、`scrape`、`crawl` 或 `interact` 中加上 `--record`，即可在本地保存 `recording.mp4` 和 `steps.json`。
- **Kits 和 App Skills：** 运行 `npx skills add lusor-ai/lusor`，把可复用的应用工作流添加到你的智能体。
