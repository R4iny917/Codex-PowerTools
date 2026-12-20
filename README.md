<h1 align="center">Codex PowerTools</h1>

<p align="center">
  <strong>把 Codex 的 Token 用量、缓存命中率和美元估价放在一起，按模型和项目拆开看。</strong>
</p>

<p align="center">
  <a href="https://nodejs.org/"><img alt="Node.js 24.2+" src="https://img.shields.io/badge/Node.js-24.2%2B-31764a"></a>
  <a href="docs/plugin.md"><img alt="MCP Apps" src="https://img.shields.io/badge/MCP-Apps-2563eb"></a>
  <a href="core/rollup.rs"><img alt="Rust and WebAssembly" src="https://img.shields.io/badge/Rust-WebAssembly-654fc1"></a>
</p>

<p align="center">
  简体中文 · <a href="README.en.md">English</a> · <a href="#一句话上手">一句话上手</a> · <a href="#快速开始">手动安装</a> · <a href="docs/plugin.md">插件指南</a> · <a href="#统计口径">统计口径</a> · <a href="#数据与隐私">数据与隐私</a>
</p>

整个插件的灵感来自 [**Agy Powertools**](https://github.com/WhiteBr1ck/agy-powertools)。感谢 [WhiteBr1ck](https://github.com/WhiteBr1ck) 和所有贡献者把用量、费用与模型分布做进同一个概览页。**Codex PowerTools** 是为 Codex 独立实现的社区版本，与原项目及 OpenAI 均无隶属关系。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview-light.png" alt="概览页展示用量记录、累计 Token、缓存命中率、参考费用和时间热力图" width="100%">
</picture>

<p align="center"><sub>所有截图都来自模拟会话。金额按模型单价估算，实际扣款以官方账单为准。</sub></p>

## 一句话上手

把下面这句话发给 Codex 或其他能在本机执行命令的 AI Agent。

```text
请把 https://github.com/R4iny917/Codex-PowerTools 装到我的 Codex 里，验证安装结果并告诉我怎么打开。
```

## 快速开始

准备好 [Node.js 24.2 或更新版本](https://nodejs.org/) 和本机 Codex 会话记录。无需 API 密钥，仓库已包含编译好的 WebAssembly 模块。

```sh
git clone https://github.com/R4iny917/Codex-PowerTools.git
cd Codex-PowerTools
npm ci --ignore-scripts
npm run build
npm start
```

**在浏览器中打开**终端显示的完整地址。预览服务只监听 `127.0.0.1`，地址含临时访问凭证，请勿分享。按 `Ctrl+C` 停止服务。Windows 用户完成首次构建后，直接双击 [launch.cmd](launch.cmd) 即可再次打开。

### 装进 Codex

如果你的 Codex CLI 支持插件命令，完成上面的构建后，在仓库根目录执行以下两条命令。

```sh
codex plugin marketplace add . --json
codex plugin add codex-powertools@codex-powertools-local --json
```

重启 Codex，在支持 MCP Apps 的客户端中查找 **Codex PowerTools**。侧栏和会话标签的可用性取决于客户端版本和工作区策略。独立预览与插件默认共用同一份统计和设置。详见[安装、验证与卸载](docs/plugin.md)。

## 哪个模型花得最多

下图中，`gpt-6.3-astra` 占 **40.3%** 的 Token，却占 **82%** 的参考费用。模型单价、缓存命中率和输出占比都会拉开这两个数字的差距。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/models-dark.png">
  <img src="docs/images/models-light.png" alt="同一组模拟数据按模型对照 Token 和费用占比，下方展示五个示例项目的用量趋势" width="100%">
</picture>

在「概览」里选一段时间，点击模型，再点一个项目。切到「用量事件」，就能逐条查看输入、缓存、输出和采用的单价来源。

| 想知道什么 | 去哪里看 |
| --- | --- |
| 哪段时间最忙，哪段时间费用最高？ | **概览** · 热力图可切换 Token、记录数和费用，悬停查看对应时段。 |
| 哪些轮次出错了？ | **错误事件** · 分开查看明确失败和主动中止的轮次。 |
| 额度什么时候重置？ | **额度** · 查看最近一次本地快照、重置时间和有足够数据时的趋势预测。 |
| 模型调价后，历史费用怎么算？ | **价格** · 为模型添加带生效日期的单价，也可以撤销。 |
| 这个月的用量折合多少月费？ | **设置** · 填入可选的订阅月费，在「额度」页比较本月参考费用。 |

## 统计口径

**参考费用（美元）** = （未缓存输入 × 输入价 + 缓存输入 × 缓存价 + 输出 × 输出价）÷ 1,000,000

- 输入已包含缓存，输出已包含推理。缓存命中率按缓存输入总量除以输入总量计算。
- 内置价格参考 [Codex 美元费率表](https://help.openai.com/en/articles/20001415-chatgpt-rate-card-for-enterprise-usd-pricing) 和 [API 公开定价](https://developers.openai.com/api/docs/pricing)。自定义价格从生效日起优先使用。没有匹配单价的记录仍计入 Token，金额留空。
- 估算未计入订阅、折扣、税费、速率倍率或额外工具费。额度取自本地日志，插件不会在线查询账户余额。

<details>
<summary>记录去重、项目归类与趋势预测</summary>

- 按当地时间统计每条有效用量增量，去除重复快照并跳过可识别的分支继承记录。一次任务可能产生多条记录。只计入本机可读取的会话，其他设备或云端的用量可能缺失。
- 项目名取工作目录的最后一段。同名目录可能归入同一项目。
- 成功率按完成轮次除以完成与报错轮次之和计算。中止另列。首字等待只统计有计时数据的轮次，整轮吞吐包含等待和工具执行时间。
- 额度预测至少需要三个不同的读数，且跨度达到一小时。快照超过 30 分钟就停止预测，周期过期后不沿用上个周期的余额。

</details>

## 数据与隐私

PowerTools 在本机增量读取 `CODEX_HOME`（默认 `~/.codex`）下的 `sessions` 和 `archived_sessions`。SQLite 索引保存计量字段、模型、项目目录名、时间、会话标识摘要和显示偏好，不保存对话正文、工具原文或登录凭据。

| 平台 | 默认数据目录 |
| --- | --- |
| Windows | `%USERPROFILE%\AppData\Local\CodexPowerTools` |
| 其他系统 | `$HOME/.local/share/CodexPowerTools` |

可用 `POWERTOOLS_DATA_DIR` 指定数据目录。卸载插件会保留本地索引。提交 [Issue](https://github.com/R4iny917/Codex-PowerTools/issues) 时请先遮住项目名和用量信息，避免上传会话日志、数据库或预览地址。

## 开发与测试

前端使用 React 和 TypeScript，Node.js 负责增量解析、SQLite 索引及 MCP 通信，[Rust 汇总模块](core/rollup.rs) 编译为 WebAssembly。

```sh
npm run check
npm run build
npm test
```

- 重编 WebAssembly 需安装 Rust 和 `wasm32-unknown-unknown` 目标，再执行 `npm run build -- --rust`。
- 浏览器测试另需 Chrome 和 Playwright。构建后执行 `node scripts/qa.mjs`，加 `--docs` 可用[模拟数据](scripts/demo.mjs)重新生成深浅两套截图。
- 第三方组件的许可说明见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
