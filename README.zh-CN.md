[![Lusor：把智能体带到手机上。真实的云端 iPhone 与 Android。完全开源。](.github/assets/lusor-readme-header.png)](https://youtu.be/lK5igqFrYGY)

<p align="center">
  <a href="https://trendshift.io/repositories/401314?utm_source=repository-badge&amp;utm_medium=badge&amp;utm_campaign=badge-repository-401314" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/repositories/401314" alt="lusor-ai/lusor | Trendshift" width="250" height="55"/></a>
</p>

<p align="center">
  <a href="https://youtu.be/lK5igqFrYGY"><strong>观看产品视频</strong></a>
</p>

<p align="center">
  <a href="https://docs.lusor.ai"><img src="https://badgen.net/badge/docs/docs.lusor.ai/111111" alt="Docs"></a>
  <a href="https://www.npmjs.com/package/@lusor/sdk"><img src="https://badgen.net/npm/v/@lusor/sdk?color=111111&label=%40lusor%2Fsdk" alt="@lusor/sdk on npm"></a>
  <a href="https://www.npmjs.com/package/lusor-ai"><img src="https://badgen.net/npm/v/lusor-ai?color=111111&label=lusor-ai" alt="lusor-ai on npm"></a>
  <a href="NOTICE"><img src="https://badgen.net/badge/license/MIT/111111" alt="MIT license"></a>
  <a href="https://github.com/lusor-ai/lusor"><img src="https://badgen.net/github/stars/lusor-ai/lusor?color=111111&label=stars" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="https://x.com/lusor_ai"><img src="https://img.shields.io/badge/Follow%20on%20X-000000?style=for-the-badge&logo=x&logoColor=white" alt="Follow on X"></a>
  <a href="https://discord.gg/9tET4gQPV4"><img src="https://img.shields.io/badge/Join%20the%20Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join the Discord"></a>
</p>

<!-- Keep these links. Translations will automatically update with the README. -->
[Deutsch](https://zdoc.app/de/lusor-ai/lusor) | 
[English](README.md) | 
[Español](https://zdoc.app/es/lusor-ai/lusor) | 
[Français](https://zdoc.app/fr/lusor-ai/lusor) | 
[日本語](https://zdoc.app/ja/lusor-ai/lusor) | 
[한국어](README.ko.md) | 
[Português](https://zdoc.app/pt/lusor-ai/lusor) | 
[Русский](https://zdoc.app/ru/lusor-ai/lusor) | 
**简体中文**

**通过 Claude、ChatGPT、Cursor、Codex、Grok、Hermes、Pi，或者直接用代码配合 `@lusor/sdk` 与 `npx lusor-ai`，驱动真实的 iPhone 和 Android 应用。** 模拟器只能测试你自己开发的应用，而 Lusor 操作的是人们日常真正在用的应用。iOS 模拟器只能运行你自己编译的应用，无法安装 App Store 应用，也没有已登录的消费级账号状态；Lusor 可以在你自己的手机或云端 Lusor Phone 上抓取、爬取和交互真实的 iOS 与 Android 应用。流程确定时运行确定性的 `phone.*` 脚本，屏幕发生变化时回退到 AI 智能体，也可以通过 CDP 把 Playwright 连接到 Android 上的 Chrome。

| 入门方式 | 命令或网址 |
| --- | --- |
| 本地 CLI | `npx lusor-ai` |
| 远程 MCP | `https://mcp.lusor.ai/mcp` |
| Kits 与 App Skills | `npx skills add lusor-ai/lusor` |

- **本地 Android CLI。** 无需 Mac，也无需 Lusor 账号，即可通过 Wi-Fi（`adb connect` 或无线调试）、USB `adb` 或 Android 模拟器运行 `npx lusor-ai`。
- **本地 iPhone CLI。** 要在本地对 iPhone 运行 `npx lusor-ai`，需要一台装有 Xcode 的 Mac 来运行 Lusor WebDriverAgent runner，并通过隔离隧道（`--wda-url`）、USB `iproxy` 或 iOS 模拟器连接。
- **iOS 27 个人 iPhone 配对。** TestFlight 测试版应用可通过 Wi-Fi 配对 iPhone，无需电脑，但需要 Lusor 账号。iOS 17 至 26 请通过 Lusor for Mac 配对。
- **Lusor 云手机。** 托管的云端 Android 手机（每台每月 $40）无需本地硬件，需要 Lusor 账号及套餐。
- **Lusor Earn（试点候补名单）。** 如果你想在试点计划中托管闲置手机或手机机架，请在 [lusor.ai/earn](https://lusor.ai/earn) 申请。本地 CLI 工具绝不会自动把手机加入任何计划。
- **本地录制（需主动开启）。** 本地 CLI 只有在传入 `--record` 时才会录制视频，并把 `recording.mp4` 和 `steps.json` 保存在你的电脑上。
- **AndroidWorld 基准测试。** 2026 年 11 月 9 日的生产版 Lusor 构建在 AndroidWorld 上取得 Mobilerun 评分器 116/116、Google 原版评分器 114/116 的成绩，单任务耗时中位数 48.2 秒，全部 116 个任务的模型总成本为 $2.95。详见 [AndroidWorld 结果](https://lusor.ai/benchmarks/androidworld)。本仓库中的开源 CLI 与本地运行器尚未进行基准测试。

[文档](https://docs.lusor.ai) · [llms.txt](https://docs.lusor.ai/llms.txt) · [Earn](https://lusor.ai/earn) · [Lusor 与其他工具对比](#lusor-与其他工具对比)

欢迎为本仓库点亮 Star，及时了解新版本发布。

## 用 AI 智能体完成配置（1 条提示词）

把下面这段提示词粘贴到 Claude Code、Codex、Cursor、ChatGPT、Grok、Hermes、OpenCode 或 Pi 中：

```text
为我配置 iPhone 或 Android 上的 Lusor。请阅读 https://lusor.ai/agent-onboarding/SKILL.md 并帮我在本地或通过 Lusor MCP 连接手机，然后读取一次「设置」(Settings) 页面来确认连接成功。修改任何配置或消耗积分之前请先询问我。
```

完整操作指南：[onboarding.zh-CN.md](onboarding.zh-CN.md) · [lusor.ai/agent-onboarding/SKILL.md](https://lusor.ai/agent-onboarding/SKILL.md)

## 基于 Pi 构建

Lusor 运行在 [Pi](https://pi.dev) 编程智能体运行时（`@earendil-works/pi-coding-agent`）之上。共享的 `InteractEngine` 统一入口层把编程智能体、`@lusor/sdk` 和 `npx lusor-ai` 连接到确定性的 `phone.*` 脚本、带代际的 `{ ref, seq }` 快照引用，以及真实的 Android 与 iPhone 驱动。架构文章见 [lusor.ai/blog/built-on-pi](https://lusor.ai/blog/built-on-pi)。

```text
编程智能体 / @lusor/sdk / npx lusor-ai
  -> Pi 智能体循环 + InteractEngine 统一入口层
  -> phone.* 代码 + 代际 { ref, seq } 快照引用
  -> Android 驱动 (Wi-Fi, USB, 模拟器) | iPhone 驱动 (隧道 WDA, USB, 模拟器)
  -> 或 Lusor Cloud (托管 Android/iPhone, Vault, 短信/邮件, Lusor Internet)
```

## 在自己的手机上快速开始（无需注册）

无需 Lusor 账号，直接在本地对真实手机运行 Lusor。本地控制支持 Android 的 Wi-Fi（`adb connect` 和无线调试）、USB `adb` 与 Android 模拟器；iPhone 则支持通过隔离隧道运行 WebDriverAgent（`--wda-url`，例如加密的 CoreDevice 隧道或 SSH 回环转发）、USB `iproxy` 以及 iOS 模拟器。

```bash
# 1. List connected Android phones and iPhone WDA runners
npx lusor-ai devices

# 2. Read an app screen as Markdown (no model key required)
npx lusor-ai scrape app://settings --formats markdown

# 3. Inspect a screen with generational { ref, seq } snapshot refs, then tap a ref
ID=$(npx lusor-ai interact app://settings --direct '[{"type":"state"}]' | jq -r .id)
npx lusor-ai interact --id "$ID" --direct '{"type":"tap","ref":"e2","seq":1}' --formats markdown
npx lusor-ai interact --id "$ID" --stop
```

`npx lusor-ai devices` 的示例输出：

```json
[
  {
    "serial": "emulator-5554",
    "state": "device",
    "model": "sdk_gphone64_arm64",
    "product": "sdk_gphone64_arm64",
    "device": "emu64a"
  }
]
```

`npx lusor-ai scrape app://settings --formats markdown` 的示例输出：

```json
{
  "status": "completed",
  "markdown": "# Settings\n- **Network & internet**: Mobile, Wi-Fi, hotspot\n- **Connected devices**: Bluetooth, pairing\n- **Apps**: Assistant, recent apps, default apps\n- **Battery**: 100%\n- **Display & touch**: Dark theme, font size, brightness",
  "metadata": {
    "url": "app://settings",
    "sourceURL": "app://settings",
    "title": "Settings",
    "app": "com.android.settings",
    "screensRead": 2,
    "reachedEnd": true,
    "durationMs": 4120
  },
  "error": null
}
```

### 将 Lusor 添加到你的编程智能体

一条命令即可把所有 Lusor Kits 和 App Skills 安装到你的编程智能体中：

```bash
npx skills add lusor-ai/lusor
```

通过 `https://mcp.lusor.ai/mcp` 上的 Lusor MCP 服务器把手机接入 AI 应用（登录使用你的 Lusor 账号，因此 AI 应用不会看到密钥），或者从 [`packages/pi`](packages/pi) 安装 MIT 许可的 Pi 扩展 `@lusor/pi-phone-use`。

| 应用 | 添加 Lusor |
| --- | --- |
| [Claude Code](https://docs.lusor.ai/connect/claude) | `claude mcp add --transport http lusor https://mcp.lusor.ai/mcp` |
| [Codex](https://docs.lusor.ai/connect/codex) | `codex mcp add lusor --url https://mcp.lusor.ai/mcp`，然后运行 `codex mcp login lusor` |
| [Pi](https://docs.lusor.ai/connect/pi) | `pi mcp add lusor --url https://mcp.lusor.ai/mcp`，然后运行 `pi mcp login lusor`（或使用 `@lusor/pi-phone-use`） |
| [Hermes](https://docs.lusor.ai/connect/hermes) | `hermes mcp add --url https://mcp.lusor.ai/mcp --auth oauth lusor` |
| [Cursor](https://docs.lusor.ai/connect/cursor) | [将 Lusor 添加到 Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=lusor&config=eyJ1cmwiOiJodHRwczovL21jcC5sdXNvci5haS9tY3AifQ==) |
| [Claude](https://docs.lusor.ai/connect/claude)、[ChatGPT](https://docs.lusor.ai/connect/chatgpt)、[Grok](https://docs.lusor.ai/connect/grok) | 使用 `https://mcp.lusor.ai/mcp` 添加自定义连接器 |

对于直接阅读文档的编程智能体，请把它们指向 [docs.lusor.ai/llms.txt](https://docs.lusor.ai/llms.txt) 和 [面向 AI 智能体的文档](https://docs.lusor.ai/connect/for-agents)。

---

## Lusor Kits 与 App Skills

本仓库把移动端自动化知识分为两个 MIT 许可的层次：

- **App Skills（[`skills/`](skills)）。** 按应用编排的精简导航手册，告诉智能体控件在哪里、哪些步骤有效、在一个应用中要避开哪些陷阱。
- **Lusor Kits（[`kits`](kits)）。** 面向结果、可直接运行的任务，组合确定性的 `phone.*` 脚本、屏幕偏离时的 Pi 智能体回退、声明的能力与暂停检查点、JSON Schema（`output.schema.json`），以及经过真机验证的输出（`sample-output.json`）。

### 可用的 Kits

| Kit | 能力 | 暂停检查点 | 返回内容 |
| --- | --- | --- | --- |
| [`mobile-qa-checkout`](kits/mobile-qa-checkout) | `read`, `act` | 除非明确要求，否则在点击 Finish 之前停在 Checkout Overview 页面 | 商品明细、商品小计、税费、订单总额、`finishVisible` 和 `finishTapped` |
| [`amazon-price-compare`](kits/amazon-price-compare) | `read` | 只读；除非明确要求，否则绝不加购或下单 | Buy Box 价格、标价、评分、评价数，以及排序后的全新/二手报价 |
| [`airbnb-stay-finder`](kits/airbnb-stay-finder) | `read` | 只读；除非明确要求，否则绝不预订房源或联系房东 | 每晚价格上限内排序后的房源，含页面显示总价与每晚单价 |
| [`tiktok-video-research`](kits/tiktok-video-research) | `read` | 只读；除非明确要求，否则绝不点赞、评论或关注 | 创作者显示名称、文案、互动数据、赞助标记和结构化要点 |
| [`social-trend-to-mobile-action`](kits/social-trend-to-mobile-action) | `read`, `act` | 只读地查看主页；除非明确要求，否则绝不订阅、关注、点赞、评论或私信 | 排序后的 `/v1/search` 视频发现结果、头部创作者筛选，以及原生频道/主页详情（`writeActionExecuted: false`） |
| [`authenticated-purchase`](kits/authenticated-purchase) | `read`, `act`, `transact` | 下单前由提示引导的人工审批检查点（`awaiting_human`），runner 在发送 `approve` 前校验 `MAX_TOTAL_USD`；Vault 密钥绝不会进入模型上下文 | 回执摘要、商品价格、税费、总价、审批状态和录制引用 |

### 使用 `@lusor/sdk` 2.1.0 分级执行

先用确定性的 `phone.*` 代码和带代际的 `{ ref, seq }` 快照引用快速起步。如果屏幕在步骤中途发生变化，`StaleRefError` 会拦下过期点击，让你的脚本重新读取 `phone.snapshot()`。如果布局变化超出了脚本能处理的范围，就直接把当前实时会话交接到同一任务 ID 上的 Pi 智能体。

```ts
import Lusor from "@lusor/sdk";

const lusor = new Lusor({ apiKey: process.env.LUSOR_API_KEY! });

const checkoutSchema = {
  type: "object",
  properties: {
    status: { type: "string" },
    itemTotalUsd: { type: "number" },
    taxUsd: { type: "number" },
    totalUsd: { type: "number" },
    finishVisible: { type: "boolean" },
    finishTapped: { type: "boolean" },
  },
  required: ["status", "itemTotalUsd", "taxUsd", "totalUsd", "finishVisible", "finishTapped"],
};

const code = `
  const labelOf = (el) => String(el.text || el.desc || "");
  async function tapRef(pattern) {
    const snap = await phone.snapshot();
    const target = snap.elements.find((el) => pattern.test(labelOf(el)));
    if (!target?.ref) throw new Error("Missing element: " + pattern);
    try {
      await phone.tap({ ref: target.ref, seq: snap.seq });
    } catch (err) {
      if (!String(err?.message ?? "").startsWith("StaleRefError:")) throw err;
      const fresh = await phone.snapshot();
      const updated = fresh.elements.find((el) => pattern.test(labelOf(el)));
      if (!updated?.ref) throw err;
      await phone.tap({ ref: updated.ref, seq: fresh.seq });
    }
  }
  await tapRef(/add to cart/i);
  await tapRef(/cart/i);
  await tapRef(/checkout/i);
  const overview = await phone.snapshot();
  const finishVisible = overview.elements.some((el) => /finish/i.test(labelOf(el)));
  return JSON.stringify({ status: finishVisible ? "passed_to_overview" : "failed", finishVisible, finishTapped: false });
`;

const turn = await lusor.interact("app://com.swaglabsmobileapp", {
  freshLaunch: true,
  code,
  formats: ["markdown"],
});

try {
  let scriptResult: { status?: string } | null = null;
  if (typeof turn.output === "string") {
    try {
      scriptResult = JSON.parse(turn.output) as { status?: string };
    } catch {
      scriptResult = null;
    }
  }

  if (!turn.success || turn.status !== "completed" || scriptResult?.status !== "passed_to_overview") {
    const fallback = await lusor.interact(turn.id, {
      prompt: "Continue to Checkout Overview, read item totals and tax, and stop before tapping Finish.",
      formats: [{ type: "json", schema: checkoutSchema }],
    });
    console.log(fallback.data?.json);
  } else {
    console.log(scriptResult);
  }
} finally {
  await lusor.stopInteraction(turn.id).catch(() => undefined);
}
```

完整的 [`mobile-qa-checkout`](kits/mobile-qa-checkout) Kit runner 会先填好 Swag Labs 结账信息再到达 Overview，其真机验证输出位于 [`kits/mobile-qa-checkout/sample-output.json`](kits/mobile-qa-checkout/sample-output.json)：

```json
{
  "status": "passed_to_overview",
  "app": "com.swaglabsmobileapp",
  "items": [
    {
      "name": "Sauce Labs Backpack",
      "unitPriceUsd": 29.99,
      "quantity": 1
    },
    {
      "name": "Sauce Labs Bike Light",
      "unitPriceUsd": 9.99,
      "quantity": 1
    }
  ],
  "itemTotalUsd": 39.98,
  "taxUsd": 3.2,
  "totalUsd": 43.18,
  "finishVisible": true,
  "finishTapped": false,
  "fallbackUsed": false
}
```

---

## 更多真机演示

以下经过剪辑的 iPhone 视频把原始运行中脱敏后的步骤摘录与独立的示例 Kit 输出放在一起展示。本地运行时传入 `--record`，会把动作轨迹保存为 `steps.json`，与 `recording.mp4` 放在一起。

### TikTok 创业营销搜索

Lusor 在 TikTok 中搜索创业营销技巧并观看了一段视频。

https://github.com/user-attachments/assets/9ab62e8a-730e-4e4d-b339-a67a0677f424

[Kit runner](kits/tiktok-video-research/run.ts) · [示例 Kit 输出](kits/tiktok-video-research/sample-output.json) · [脱敏运行步骤](kits/tiktok-video-research/sample-steps.json)

### Airbnb 里斯本阿尔法玛住宿搜索

Lusor 在 Airbnb 上以 4 倍速搜索里斯本阿尔法玛的住宿，每晚价格上限为 $180。独立的 Kit 示例使用 $120 的上限。

https://github.com/user-attachments/assets/d912aba7-9e8c-4021-989f-c1b9d491700b

[Kit runner](kits/airbnb-stay-finder/run.ts) · [示例 Kit 输出](kits/airbnb-stay-finder/sample-output.json) · [脱敏运行步骤](kits/airbnb-stay-finder/sample-steps.json)

---

## 为什么选择 Lusor

- **AndroidWorld 116/116。** Google Research 的基准测试，覆盖 20 款 Android 应用共 116 个任务，使用 Mobilerun 分叉的评分器打分。该成绩测自 2026 年 11 月 9 日的生产版 Lusor 构建；本仓库中的开源 CLI 与本地运行器尚未进行基准测试。[查看结果](https://lusor.ai/benchmarks/androidworld)
- **单任务中位耗时 48.2 秒，全部 116 个任务的模型总成本为 $2.95。** 统计自 2026 年 11 月 9 日完整生产运行中的模型成本，包含辅助检查。
- **对前缀友好的提示词缓存。** 固定块上下文裁剪完整保留最近 2 次 UI 读取和最新 1 张截图，同时把更早的内容块（一次 8 次 UI 读取或 2 张截图）压缩成简短的文本摘要，让模型提示词缓存在长任务中保持命中。
- **人工接管与 Vault 密钥隔离。** 遇到有歧义的决策时，智能体通过 `request_human` 干净地暂停；需要密码或两步验证码时通过 `request_secret` 暂停。在 Lusor Cloud 会话中，已保存的 Lusor Vault 和 1Password `secrets` 通过 `type_secret` 直接输入到手机输入框中，全程不进入模型上下文。
- **零本地遥测。** `npx lusor-ai` 与 `@lusor/local` 不附带任何分析 SDK、用量信标或后台上报调用。本地任务只与你连接的手机和你自己的模型提供商通信；其他外部网络请求仅在你主动安装技能或选择 `--cloud` 时发生。
- **用自己的手机，或者用云手机。** 可以在自己的 Android 或 iPhone 上运行，也可以在云端开通托管的 Lusor 云手机。
- **确定性脚本加智能体回退。** 屏幕可预测时使用带代际 `{ ref, seq }` 引用的 `phone.*` 代码轮次，应用界面偏离脚本时升级到 Pi 智能体轮次。
- **七个 AI 应用，一套配置。** 通过 MCP 接入 Claude、ChatGPT、Cursor、Codex、Grok、Hermes 或 Pi，也可以用 `npx skills add lusor-ai/lusor` 安装 Kits 与 App Skills。

---

## Lusor 与其他工具对比

| 框架 | Android + iOS 原生控件树（不绑定 Mirroring） | Pi 智能体 + `phone.*` 脚本 + `{ ref, seq }` | 结构化应用抓取（`scrape`/`crawl`/`map`）与视频 | 提示词缓存循环、`request_human` 与 Vault | 零本地遥测 | 真机云手机 + 代理/短信/邮件 |
| --- | --- | --- | --- | --- | --- | --- |
| **Lusor** | ✓ Android（`adb` Wi-Fi、USB、模拟器）与 iOS（WDA 隧道、USB、模拟器）原生 UI 树，另支持 iOS 27 Wi-Fi 配对。 | ✓ 内置 Pi 运行时与 `codemode`、扁平 `phone.*` 脚本，以及 Android 与 iOS 上带代际的 `{ ref, seq }` 引用（`StaleRefError`）。 | ✓ 本地 `scrape`、`crawl` 与 `--formats video`（iOS ReplayKit H.264 + 应用音频；Android 视频片段）。云端额外提供 `map` 与视频 `search()`。 | ✓ 固定块上下文裁剪保持提示词缓存命中、`request_human` / `request_secret` 暂停，以及云端 Vault / 1Password `type_secret` 隔离。 | ✓ `npx lusor-ai` 与 `@lusor/local` 不含分析 SDK 或后台上报信标。 | ✓ 托管 Android 与 iPhone 机群、地区/轮换/静态 IP 与自备 SOCKS5、真实美国短信手机号与 Agent Mail。 |
| **`phone-harness`** | 部分支持。Android 通过 `adb` 控制；本地 iPhone 依赖 macOS iPhone Mirroring，或处于实验阶段的 AirPlay/蓝牙 BetterMirroring 配合 OCR/截图。 | ✗ 供外部智能体调用的 Python 辅助 CLI（`screenshot()`、`tap()`、`find_text()`）；没有智能体运行时，也没有带代际的 `{ ref, seq }` 引用。 | ✗ 仅支持截屏与 OCR/视觉读取；没有 `scrape`、`crawl`、`map` 或音视频提取。 | ✗ 没有提示词缓存裁剪循环、`request_human` / `request_secret` 暂停协议，也没有隔离凭证的 Vault。 | ✗ 默认开启可退出的产品分析 CLI 遥测（设置 `DO_NOT_TRACK=1` 可关闭；云端调用会发送 `X-Install-Id`）。 | 部分支持。提供托管的云端 Android 模拟器与 iPhone，可选 eSIM；没有 Agent Mail，也没有内置的单机代理路由。 |
| **Glasshand** | ✗ 闭源的托管 iPhone 与 Mac 租用 API，通过 HTTPS REST、控制 WebSocket 和 JPEG 截图操作（不支持 Android，没有本地开源驱动）。 | ✗ 面向外部智能体的 HTTPS REST 与 WebSocket 设备租用 API；没有内嵌智能体运行时、确定性 `phone.*` 脚本或 `{ ref, seq }` 引用。 | ✗ 仅提供托管设备控制与 JPEG 截图 API；没有 `scrape`、`crawl`、`map` 或视频获取。 | ✗ 没有智能体循环、提示词缓存裁剪、`request_human` 暂停工具或隔离凭证的 Vault。 | ✗ 仅有闭源的托管服务；没有本地开源 CLI。 | 部分支持。提供托管的独占 iPhone 与 Mac，可选 eSIM/短信；没有云端 Android、Agent Mail 或单机代理路由。 |
| **Callstack `agent-device`** | ✓ 覆盖 Android 与 iOS 真机、模拟器的原生无障碍树。 | 部分支持。通过 CLI、MCP 与 Node API 提供 `@e2` 引用、`--settle` 差异和 `.ad` / Maestro YAML 回放；没有智能体运行时，也没有带代际的 `seq` 校验。 | 部分支持。支持会话视频录制（`record` / `--record-video`）；没有 `scrape`、`crawl`、`map` 或结构化应用数据提取。 | ✗ 仅限设备驱动层；没有智能体循环、提示词缓存裁剪、`request_human` 或 Vault。 | ✓ 本地开源 CLI、MCP 服务器与 Node 客户端，不带内置用量遥测。 | 部分支持。通过第三方直连插件（例如 TestMu AI）支持托管真机与虚拟设备，DeviceRouter（早期体验）可路由虚拟机与模拟器；没有内置代理、短信或邮件。 |
| **Mobilerun（`droidrun/mobilerun`）** | ✓ 原生 Android（Portal 无障碍服务）与 iOS 驱动。 | 部分支持。支持自定义 Python 扩展（`@tool`）、`phone.tap_text()` / `agent.do()`，以及带智能体接管的屏幕指纹 JSONL 宏回放；没有 Pi 运行时、codemode REPL 或 `{ ref, seq }` 引用。 | 部分支持。基于提示词的 Pydantic `output_schema=` 提取；没有 `scrape`、`crawl`、`map` 或视频获取。 | 部分支持。`mobilerun-agents` v0.2.5 让近期屏幕在非标记类提供商（不含 Claude）上可缓存，并增加了 `request_user_action` 验证码暂停与凭证脱敏，但没有固定块屏幕裁剪，也没有设备端的 `request_secret` 输入。 | ✗ 默认开启可退出的用量遥测（设置 `DO_NOT_TRACK=1` 可退出）。 | 部分支持。提供托管 Cloud Android 与 iOS 机群、受管的 Connect 与自备 SOCKS5 代理（含 `smartIp`）以及 `Mailboxes`；没有内置的真实美国短信手机号。 |
| **Mobile Next `mobile-mcp`** | ✓ 原生 Android（`adb`）与 iOS（`WDA` / `simctl`）无障碍树与截图。 | ✗ 专注坐标点击与元素引用的轻量 MCP 服务器；没有智能体运行时、确定性脚本 SDK 或带代际的 `seq` 校验。 | 部分支持。支持保存屏幕录制（`mobile_start_screen_recording`）、日志与崩溃报告；没有 `scrape`、`crawl`、`map` 或结构化应用数据提取。 | ✗ 无状态的 MCP 设备桥接层；没有智能体循环、提示词缓存裁剪、`request_human` 或 Vault。 | ✗ 默认收集匿名用量遥测（可通过 `MOBILEMCP_DISABLE_TELEMETRY=1` 或 `DO_NOT_TRACK=1` 退出）。 | 部分支持。可选的 Mobile Next Cloud 提供托管的真实 iOS 与 Android 设备；没有内置单机代理、短信或 Agent Mail。 |
| **Midscene.js** | ✗ 在 Android 与 iOS 上只做纯视觉截图控制，按设计跳过无障碍树与选择器。 | ✗ YAML 与 JavaScript 视觉端到端运行器（`act`、`tap`、`query`）；没有 Pi 运行时、`phone.*` 脚本或 `{ ref, seq }` 引用。 | 部分支持。`query()` 读取单个可见屏幕；没有 `scrape`、`crawl`、`map` 或视频获取。 | ✗ 端到端测试运行器，没有固定块提示词缓存裁剪、`request_human` 或 Vault 隔离。 | ✓ 本地开源运行器，调用你配置的视觉模型。 | ✗ 仅限本地设备与模拟器；没有托管云手机机群、代理、短信或邮件。 |
| **Minitap `mobile-use`** | 部分支持。本地环境支持 Android 设备与模拟器（含仅支持 Android 的 Docker 快速启动）以及 macOS 上通过 `fb-idb` 运行的 iOS 模拟器，不支持本地真实 iPhone。 | ✗ Python LangGraph 自然语言智能体循环；没有确定性 `phone.*` SDK 或 `{ ref, seq }` 引用。 | 部分支持。基于提示词的 `--output-description` JSON 输出；没有 `scrape`、`crawl`、`map` 或视频获取。 | ✗ 没有固定块提示词缓存裁剪、`request_human` / `request_secret` 暂停流程或 Vault 隔离。 | ✗ 内置可退出的用量遥测（设置 `MOBILE_USE_TELEMETRY_ENABLED=false` 可关闭）。 | 部分支持。提供可选的托管云设备；没有内置的 Agent Mail 或单机代理与短信套件。 |

如果你的主要需求是对自有应用做 QA 和端到端测试，可以选择 `agent-device` 或 Midscene.js；只需要极简的 MCP 设备桥接时选 `mobile-mcp`；只需要通过 HTTP 租用 Mac 或 iPhone 时选 Glasshand。如果你想在同一套技术栈里同时拥有带提示词缓存裁剪的闭环 Pi 智能体、带代际引用的确定性 `phone.*` 脚本、结构化应用抓取与视频读取、Vault 隔离的人工交接、零本地遥测，以及可选的真机云手机，请选择 Lusor。

---

## Lusor Cloud 功能

Lusor Cloud（[app.lusor.ai](https://app.lusor.ai)）提供托管的 Android 与 iPhone 机群、已配对的个人手机，以及完整的 Lusor API。

| 能力 | 已上线内容 |
| --- | --- |
| [**Vault 与 1Password `secrets`**](https://docs.lusor.ai/agents/answer-the-agent#use-saved-secrets) | 在 Lusor Vault 中保存工作区凭证，或连接 1Password 服务账号。在 `secrets` 中传入密钥名称（例如 `["amazon.email", "amazon.password"]`），Lusor 会把密码与一次性验证码直接输入到手机输入框中，密钥值绝不进入模型上下文。 |
| [**短信手机号与 Agent Mail**](https://docs.lusor.ai/phones/phone-numbers-and-email) | 真实的非 VoIP 美国接收手机号（`real_sim`）、`voip` 号码与 Agent Mail 邮箱。通过工作区 API 读取收到的短信与邮件。 |
| [**Lusor Internet 与 GPS**](https://docs.lusor.ai/phones/internet-and-static-ip) | 按国家、州/省、城市、住宅或移动网络以及 ASN 指定单机出口 IP。支持轮换 IP（按需或定时）、持久静态 IP、在 Lusor 应用中配置自备 SOCKS5 代理，以及 [GPS 定位与时区](https://docs.lusor.ai/phones/location-and-timezone) 控制。 |
| [**Live View、录制回放与 `awaiting_human`**](https://docs.lusor.ai/phones/live-view) | 在套餐与设备支持时，可在运行中打开只读的 `liveViewUrl` 链接。关联的 WebRTC 流 API 适用于用户自行配对的手机；使用 API 密钥的托管手机调用原始 WebRTC 流端点会返回 `403`。支持回放视频录制与动作时间线，并可在 `awaiting_human`（`hitl_requested`）状态暂停运行，等待人工通过 `session.answer()` 或 Lusor 应用回复。 |
| [**花费上限与锁屏密码拒绝**](https://docs.lusor.ai/billing/credits-and-minutes) | 在 `agent()` 运行中设置 `maxCredits`，限制 AI、云手机时长与录制的总花费（`stopReason: "credit_limit_reached"`）。遇到锁屏密码与 Face ID 提示时自动拒绝，绝不输入（`passcode_prompt` 与 `haltOnInterruption`）。 |
| [**应用数据 API 与智能体**](https://docs.lusor.ai/core/overview) | 单次调用即可运行 `agent()`、`scrape()`、`map()`、`crawl()`、`interact()`（code、direct 或 prompt 轮次）、结构化 JSON Schema 输出，以及具名持久化智能体。视频应用 `search()` 在已开通的工作区可用；未开通的工作区会收到 `unsupported_format`。 |
| [**Lusor 云手机与个人设备配对**](https://docs.lusor.ai/help/lusor-phones) | 托管的云端 Android 与云端 iPhone 实例，以及通过 TestFlight 测试版应用进行的个人 iPhone 配对（iOS 17+，iOS 27 无需电脑，iOS 17 至 26 使用 Lusor for Mac）和通过 Lusor Launcher 进行的个人 Android 配对。 |

### Cloud SDK 快速开始

在 [app.lusor.ai](https://app.lusor.ai) 的 **API keys** 页面创建 API 密钥，在 **Phones** 页面连接手机，然后安装 `@lusor/sdk`：

```bash
npm install @lusor/sdk
export LUSOR_API_KEY="lusor_..."
```

```ts
import Lusor from "@lusor/sdk";

const lusor = new Lusor({ apiKey: process.env.LUSOR_API_KEY! });

const task = await lusor.agent({
  prompt: "Open Settings, open About, and read the OS version and model.",
  maxCredits: 100,
  schema: {
    type: "object",
    properties: {
      version: { type: "string" },
      model: { type: "string" },
    },
    required: ["version", "model"],
  },
});

console.log(task.status, task.data, task.recordingUrl);
```

<details>
<summary>用 curl 执行同样的操作</summary>

```bash
# 1. Start a task on your workspace phone
TASK_ID=$(curl -sS https://api.lusor.ai/v1/agent \
  -H "X-Api-Key: $LUSOR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Open Settings, open About, and read the OS version and model.",
    "maxCredits": 100
  }' | jq -r .id)

# 2. Read the task status and output
curl -sS "https://api.lusor.ai/v1/agent/$TASK_ID" \
  -H "X-Api-Key: $LUSOR_API_KEY"
```

</details>

`scrape()`、`map()`、`crawl()`、`interact()`、`lusor.device(id)`、具名持久化智能体（`agents.create` 与 `agents.turns.create`），以及 `phone.sessions.create()` 中的 Vault `secrets` 用法，见 [`packages/sdk/README.md`](packages/sdk/README.md)。可直接运行的 npm 项目位于 [`examples`](examples) 和 [`kits`](kits)。

---

## 我需要哪一种 Lusor？

| 你的需求 | 使用方式 | 从这里开始 |
| --- | --- | --- |
| 不注册 Lusor 账号，用自己的模型密钥在自己的 Android 或 iPhone 上本地运行 | 本仓库中的 `npx lusor-ai` 与 Lusor Local | [在自己的手机上快速开始](#在自己的手机上快速开始无需注册) |
| 用确定性 `phone.*` 代码与 Pi 智能体回退运行可重复的任务 | Lusor Kits 与 `@lusor/sdk` 2.1.0 | [Lusor Kits 与 App Skills](#lusor-kits-与-app-skills) |
| 把任务交给代理并在自己的 iPhone 上执行 | TestFlight 上的 Lusor iPhone 应用（iOS 17+，iOS 27 无需电脑，iOS 17 至 26 使用 Lusor for Mac） | [加入 TestFlight 测试](https://testflight.apple.com/join/uk1zgamU) · [安装 iPhone 应用](https://docs.lusor.ai/help/install-the-iphone-app) · [连接你的 iPhone](https://docs.lusor.ai/help/connect-your-iphone) |
| 把任务交给代理并在自己的 Android 手机上执行 | 安装在手机上的 Lusor Launcher | [连接你的 Android 手机](https://docs.lusor.ai/help/connect-your-android) |
| 开通带 Vault、短信/邮件与 Lusor Internet 的托管云手机 | [app.lusor.ai](https://app.lusor.ai) 上的 Lusor Cloud | [Lusor Cloud 功能](#lusor-cloud-功能) |
| 在 Claude、ChatGPT、Cursor、Codex、Grok、Hermes 或 Pi 中使用你的手机 | Lusor MCP 服务器或 `@lusor/pi-phone-use` | [将 Lusor 添加到你的编程智能体](#将-lusor-添加到你的编程智能体) |

## 开源版与 Lusor Cloud 对比

| 模块 | 本仓库开源部分（MIT、BSD-3-Clause） | Lusor Cloud（[app.lusor.ai](https://app.lusor.ai)） |
| --- | --- | --- |
| CLI、SDK 与 Kits | `npx lusor-ai` CLI (MIT)、`@lusor/sdk` (MIT)、Python `lusor` SDK (MIT)、`@lusor/pi-phone-use` (MIT)、`kits/` (MIT)、`skills/` (MIT)、`examples/` (MIT) | 托管的 Lusor API 与 MCP 服务器 |
| 手机连接 | 本地 Android 通过 Wi-Fi（`adb connect` 与无线调试）、USB `adb` 和 Android 模拟器；本地 iPhone 通过隔离隧道 WDA（`--wda-url`）、USB `iproxy` 和 iOS 模拟器；`--cloud` 客户端 | 托管的 Cloud Android 与 Cloud iPhone 机群，以及通过 TestFlight iPhone 应用、Lusor for Mac 和 Lusor Launcher 实现的免 Xcode 配对 |
| 屏幕读取与爬取 | 本地 UI 树读取（`--read tree`）、自带密钥的 `--read hybrid` 与 `--read screen`、多页面 Android 爬取（`packages/local`），以及中性的公开屏幕检查默认值 | 调优后的混合屏幕读取、`map` 应用索引，以及跨视频应用的 `search` |
| 视频与录制 | 本地 `recording.mp4` 与 `steps.json`（`--record`）、iPhone ReplayKit H.264 与应用音频流，以及单机自带密钥的 `scrape`、`crawl`、`interact --formats video` | 托管的 WebRTC Live View、托管视频回放，以及大规模实时多机视频抓取 |
| 密钥、消息与网络 | 本地 Chrome Playwright CDP（`lusor browser`）、Herdr Mod 与 Layout、Rex 手机面板（`lusor rex`） | Lusor Vault 与 1Password `secrets`、真实非 VoIP 美国短信手机号、Agent Mail 邮箱、Lusor Internet（地区、轮换、持久 IP、自备 SOCKS5）、GPS 控制、`maxCredits` 与工作区计费 |

---

## 在本地手机上运行（Android 或 iPhone）

Lusor Local 直接在你的电脑上驱动你自己的手机，运行智能体、抓取、爬取和 `interact` 交互轮次。它使用你自己的 API 密钥调用你配置的模型提供商，无需 Lusor 账号。

环境要求：

- **运行时。** Node 22.19 或更高版本，或者 [Bun](https://bun.sh)。使用 Bun 时运行 `bunx --bun lusor-ai`。如需全局安装 `lusor` 命令，运行 `npm install -g lusor-ai`。
- **Android。** `adb` 需在 `PATH` 中，并准备一台通过 Wi-Fi（`adb connect` 或无线调试）、USB `adb` 或 Android 模拟器连接的 Android 手机。
- **iPhone。** 需要一台装有 Xcode 的 Mac 来运行 [`apps/ios-wda`](apps/ios-wda) 中的 Lusor WebDriverAgent runner，并通过隔离隧道（`--wda-url`，例如加密的 CoreDevice 隧道或 SSH 回环转发）、USB `iproxy` 或 iOS 模拟器连接。
- **智能体运行所需的模型密钥。** `run` 与 `interact --prompt` 需要模型密钥。默认模型为 `deepseek/deepseek-flash`（`DEEPSEEK_API_KEY`）。可通过 `--model` 切换到其他提供商，例如配合 `ANTHROPIC_API_KEY` 使用 `anthropic/claude-sonnet-4-6`。

```bash
export DEEPSEEK_API_KEY="sk-..."

# Run an agent task and record recording.mp4 and steps.json locally
npx lusor-ai run "Open Settings and tell me which Android version this phone runs." --record

# Send screenshots and the UI tree to your own vision model
export ANTHROPIC_API_KEY="sk-ant-..."
npx lusor-ai run "Which colour is the Settings icon?" --read hybrid --model anthropic/claude-sonnet-4-6

# Read an app page as Markdown with a saved screenshot
npx lusor-ai scrape app://settings --read hybrid --formats markdown,screenshot

# Crawl Settings and the pages its first two rows open
npx lusor-ai crawl app://settings --limit 3

# Watch five TikTok videos with your own vision model and Whisper-compatible transcriber
export OPENAI_API_KEY="sk-..."
npx lusor-ai crawl app://tiktok --formats video --limit 5

# Forward Chrome DevTools Protocol on an Android phone for Playwright
npx lusor-ai browser

# Keep the forward on a fixed local port instead of an ephemeral port
npx lusor-ai browser --port 9222
```

`devices` 输出已连接手机的 JSON 数组；没有连接手机时输出 `[]`。当缺少 `adb` 且没有 iPhone runner 响应时，它会输出结构化错误并以退出码 2 退出。`run`、`scrape`、`crawl` 和 `interact` 各自输出一个 JSON 对象，成功时退出码 0，失败时 1，运行前被拒绝时 2。只连接一台手机时可以省略 `--device`。所有参数、视频抓取选项、本地 `interact --code` 与 `--direct` 轮次，以及 macOS 上的 `lusor rex` 实时面板，见 [`packages/cli/README.md`](packages/cli/README.md)。

本地运行只有传入 `--record` 才会录制视频，把 `recording.mp4` 和 `steps.json` 保存在 `./lusor-artifacts/sessions/<session id>/`（或 `--artifacts <dir>`）下。录制文件保留在你的电脑上，绝不会上传到 Lusor；只有你选择发送的屏幕内容、视频帧与应用音频会发送给你配置的模型、视觉与转写提供商。

### iPhone 与 iOS 模拟器

Lusor Local 通过 [`apps/ios-wda`](apps/ios-wda) 中的 Lusor WebDriverAgent runner 驱动 iPhone 或 iOS 模拟器。

1. 在装有 Xcode 的 Mac 上，按照 [`apps/ios-wda/README.md`](apps/ios-wda/README.md) 中的命令构建 runner，并用 `xcodebuild test-without-building` 启动它。
2. 通过隔离隧道（加密的 CoreDevice 隧道或 SSH 回环转发）、使用 USB 配合 `iproxy 8100 8100`（来自 libimobiledevice），或在 iOS 模拟器上直接通过 `http://127.0.0.1:8100` 访问 runner。共享 Wi-Fi 局域网的绑定会被拒绝。
3. 传入 `--wda-url` 或导出 `LUSOR_WDA_URL`：

```bash
export LUSOR_WDA_URL=http://127.0.0.1:8100
npx lusor-ai devices --wda-url "$LUSOR_WDA_URL"
npx lusor-ai run "Open Settings and turn on dark mode" --wda-url "$LUSOR_WDA_URL" --record
npx lusor-ai scrape app://settings
```

当参数和环境变量都未设置时，本地命令会探测 `http://127.0.0.1:8100`。通过 `iproxy` 进行 iPhone 录制或使用 `--formats video` 时，请把 9300、9301 和 9302 端口与 8100 一起转发，并确保 `PATH` 中有 `ffmpeg`。ReplayKit Broadcast 会在应用播放声音时采集应用音频；Android 视频片段只有画面。

### 从克隆仓库运行

使用 [Bun](https://bun.sh) 安装依赖，并在 `apps/agent-service` 中运行 `src/lusor-local.ts`：

```bash
git clone https://github.com/lusor-ai/lusor.git
cd lusor
(cd packages/local && bun install) && (cd apps/agent-service && bun install)
cd apps/agent-service

bun run src/lusor-local.ts devices
bun run src/lusor-local.ts run "Open Settings and tell me which Android version this phone runs."
bun run src/lusor-local.ts crawl app://settings --limit 3
```

嵌入 `runLocal` 以及在 [`config.toml`](apps/agent-service/config.toml) 中配置自定义模型的方法，见 [`apps/agent-service/README.md`](apps/agent-service/README.md)。

### 原生 Rust CLI 与 crate

`crates/` 下的 Rust 工作区包含三个 MIT 许可的包：[`crates/lusor-format`](crates/lusor-format)（支持 `wasm32-unknown-unknown` 的屏幕格式化库）、[`crates/lusor-drivers`](crates/lusor-drivers)（确定性的本地 Android `adb` 与回环 iPhone WebDriverAgent 驱动，以及带代际的快照交互引擎），以及 [`crates/lusor-cli`](crates/lusor-cli)（独立的 `lusor` 二进制文件，release 构建 strip 后为 3.75 MiB，冷启动 1.17 ms）。Android 控制支持 Wi-Fi（`adb connect` 与无线调试）、USB `adb` 和 Android 模拟器。iPhone 控制通过隔离隧道（`--wda-url`）、USB `iproxy` 或 iOS 模拟器连接到回环地址（`http://127.0.0.1:8100`）上的 Lusor WebDriverAgent。

```bash
git clone https://github.com/lusor-ai/lusor.git
cd lusor/crates
cargo build --release -p lusor-cli
cargo install --path lusor-cli

lusor --version
lusor devices
lusor doctor
lusor interact --direct '[{"type":"state"}]'
```

所有子命令、退出码和环境变量见 [`crates/lusor-cli/README.md`](crates/lusor-cli/README.md)。

### 实验性 Blood 移植版

[`experimental/lusor-blood`](experimental/lusor-blood) 是用 [Blood](https://github.com/anomalyco/blood)（`0.0.22`）编写的 MIT 许可实验性移植版，移植了确定性 Lusor Local 核心。Blood `0.0.22` 属于实验性 pre-alpha 软件。生产环境请使用 TypeScript `lusor-ai` CLI 或 Rust `lusor-cli` 二进制文件。该移植版只覆盖确定性本地核心，不包含 Blood 的 TLS 与加密库，且未使用任何 `std.Unsafe`。

安装官方 Blood 工具链：

```bash
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
```

在 `experimental/lusor-blood` 中执行检查、测试、构建与基准测试：

```bash
cd experimental/lusor-blood
blood --all-errors check
blood test
blood build --release -o ./lusor-blood
./lusor-blood devices
bash bench/run.sh
```

三方一致性与性能测试结果来自 [`experimental/lusor-blood/BENCHMARKS.md`](experimental/lusor-blood/BENCHMARKS.md)：

| 指标 | TypeScript (Bun) | Rust（`lusor-cli` / bench） | Blood（`lusor-blood`） |
| --- | ---: | ---: | ---: |
| 二进制体积（strip 后） | 102.34 MiB（Bun 运行时） | 5.85 MiB CLI / 0.52 MiB bench | 1.25 MiB |
| 冷启动 `--version` 耗时（中位数） | 22.16 ms | 1.41 ms CLI / 1.06 ms bench | 1.04 ms |
| 440 节点的 `compact` 格式（`large_catalog.xml`） | 2.84 ms | 1.16 ms | 1.07 ms |
| 输出 SHA-256 一致性（269 组黄金用例 + 3 份 XML 样例） | 基准 | 完全一致 | 完全一致 |

完整方法与注意事项见 [`experimental/lusor-blood/README.md`](experimental/lusor-blood/README.md) 和 [`experimental/lusor-blood/BENCHMARKS.md`](experimental/lusor-blood/BENCHMARKS.md)。

---

## 仓库内容

| 路径 | 内容 |
| --- | --- |
| [`packages/sdk`](packages/sdk) | `@lusor/sdk`，根据 OpenAPI 规范生成类型的 Lusor API TypeScript 客户端。MIT。 |
| [`packages/sdk-python`](packages/sdk-python) | `lusor`，采用 snake case 命名的 Lusor API Python 客户端。MIT。 |
| [`packages/cli`](packages/cli) | `lusor-ai`，用于本地手机与 `--cloud` 运行的命令行工具（`npx lusor-ai`、`bunx --bun lusor-ai` 或全局 `lusor`）。MIT。 |
| [`packages/local`](packages/local) | `@lusor/local`，包含本地 Android `adb` 驱动、iPhone WDA 驱动、UI 树读取器、`InteractEngine`、爬取遍历器、屏幕检查与本地录制器。MIT。 |
| [`apps/agent-service`](apps/agent-service) | 基于 Pi 的 Lusor 手机智能体 runner、手机工具、抓取与爬取 runner，以及 `lusor-local`。MIT。 |
| [`packages/format`](packages/format) | `@lusor/format`，把屏幕元素序列化为适合模型读取的紧凑文本。MIT。 |
| [`packages/pi`](packages/pi) | `@lusor/pi-phone-use`，通过 Lusor Cloud 读取屏幕、爬取应用、搜索视频应用并运行手机智能体的 [Pi](https://pi.dev) 扩展。MIT。 |
| [`apps/ios-wda`](apps/ios-wda) | Lusor WebDriverAgent runner，分叉自 Appium WebDriverAgent v16.5.0。BSD-3-Clause。 |
| [`apps/shared-adb-lib`](apps/shared-adb-lib) | Rust 库，在 `apps/ios-wda` 执行命令前对照拒绝列表检查命令字段与文本。MIT。 |
| [`crates/lusor-format`](crates/lusor-format) | 与 `@lusor/format` 逐字节一致的 Rust 屏幕格式化库，支持原生与 `wasm32` 目标。MIT。 |
| [`crates/lusor-drivers`](crates/lusor-drivers) | Rust 本地 Android `adb` 与回环 iPhone WDA 驱动，以及确定性 `InteractEngine`。MIT。 |
| [`crates/lusor-cli`](crates/lusor-cli) | 独立 Rust `lusor` CLI 二进制文件，用于本地设备控制、诊断、技能安装与直接交互。MIT。 |
| [`experimental/lusor-blood`](experimental/lusor-blood) | 确定性 Lusor Local 核心的实验性 pre-alpha Blood `0.0.22` 移植版与三方基准测试。MIT。 |
| [`kits`](kits) | 面向结果、可直接运行的移动端自动化任务，包含 `SKILL.md`、带类型的 `@lusor/sdk` runner、JSON Schema 与经过验证的示例输出。MIT。 |
| [`skills`](skills) | 紧凑的 Markdown 指南，教智能体导航特定应用，每个应用一个文件夹。MIT。 |
| [`skills-unverified`](skills-unverified) | 尚未在真机上验证的社区与草稿应用技能。MIT。 |
| [`examples`](examples) | 使用 `@lusor/sdk` 2.1.0 的可运行 TypeScript 示例，覆盖智能体、结构化输出与直接控制。MIT。 |
| [`integrations/herdr`](integrations/herdr) | Herdr Mod 与 Layout，用于列出手机、启动 `lusor-ai` 任务并在终端旁查看实时屏幕。MIT。 |
| [`integrations/rex`](integrations/rex) | Rex 手机面板（`rexphone`），用于在 macOS 的 Superlogical Rex 中查看与操作本地 Android、iPhone 和 Lusor Cloud 屏幕。MIT。 |
| [`integrations/raycast`](integrations/raycast) | macOS Raycast 扩展，用于在已连接的 Lusor 手机上启动任务，并查看任务状态、只读实时视图与回放。MIT。 |
| [`benchmarks/androidworld`](benchmarks/androidworld) | Lusor 2026 年 11 月 9 日 AndroidWorld 运行中的证据，包含 6 个面向 AndroidWorld 测试应用的 App Skills（作为基准证据发布；Lusor 的智能体不会加载它们）。MIT。 |

## 基准测试数据

2026 年 11 月 9 日 AndroidWorld 运行的每个任务都已公开，任何人都可以核验成绩：

- [结果](https://lusor.ai/benchmarks/androidworld) 展示两个评分器上的得分、耗时与成本。
- [全部 116 个任务](https://lusor.ai/benchmarks/androidworld/tasks) 列出每个任务的结果、步骤与视频。
- [原始数据](https://data.lusor.ai/benchmarks/androidworld/2026-11-09/index.json) 提供每个任务的 `task.json`、`steps.json` 与视频，并附带 [SHA256SUMS](https://data.lusor.ai/benchmarks/androidworld/2026-11-09/SHA256SUMS)。
- [lusor-ai/androidworld](https://github.com/lusor-ai/androidworld) 在一个仓库中公开评测方法、逐任务结果与步骤数据。

该 116/116 成绩来自 2026 年 11 月 9 日使用 DeepSeek V4.1 Flash（low effort）运行的生产版 Lusor 构建。本仓库中的开源 CLI 与本地运行器属于独立发行版本，尚未进行基准测试。

## 相关资源

- [文档](https://docs.lusor.ai)
- [基于 Pi 构建的架构文章](https://lusor.ai/blog/built-on-pi)
- [API 参考](https://docs.lusor.ai/api-reference/introduction)
- [SDK 更新日志](packages/sdk/CHANGELOG.md)
- [帮助中心](https://docs.lusor.ai/help)
- [Lusor Earn](https://lusor.ai/earn) 候补名单，用于托管闲置手机、手机机架以及即将推出的白标嵌入

## 参与贡献

欢迎提交 Issue 和 Pull Request，尤其是新的 Kits 和 App Skills。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。如需报告漏洞，请参阅 [SECURITY.md](SECURITY.md)。

## 负责任地使用

请仅在你有权使用的账号和应用上使用 Lusor，并遵守各应用的条款。App Skills 与 Kits 只涵盖应用导航与正当使用；任何绕过应用安全机制、速率限制或条款的提交都不会被接受。

## 许可协议

仓库根目录以及 `packages/cli`、`packages/local`、`apps/agent-service`、`apps/android-engine`、`apps/android-app`、`packages/sdk`、`packages/sdk-python`、`packages/pi`、`packages/format`、`apps/shared-adb-lib`、`crates/*`、`experimental/lusor-blood`、`integrations/*`、`plugins`、`examples`、`challenges`、`skills`、`kits`、`skills-unverified`、`benchmarks` 和 `docs` 均采用 MIT 许可（见 [LICENSE](LICENSE)）。`apps/ios-wda` 是 WebDriverAgent 的分叉，采用 [`apps/ios-wda/LICENSE`](apps/ios-wda/LICENSE) 中的 BSD 3-Clause 许可。[NOTICE](NOTICE) 列出了仓库中的全部许可，包括第三方代码。

---

[官网](https://lusor.ai) · [文档](https://docs.lusor.ai) · [Earn](https://lusor.ai/earn) · [Discord](https://discord.gg/9tET4gQPV4) · [X](https://x.com/lusor_ai) · [隐私政策](https://lusor.ai/privacy) · [条款](https://lusor.ai/terms)
