<h1 align="center">Codex PowerTools</h1>

<p align="center">
  <strong>See where your Codex tokens go, how much input comes from cache, and what each project would cost at published rates.</strong>
</p>

<p align="center">
  <a href="https://nodejs.org/"><img alt="Node.js 24.2+" src="https://img.shields.io/badge/Node.js-24.2%2B-31764a"></a>
  <a href="docs/plugin.md"><img alt="MCP Apps" src="https://img.shields.io/badge/MCP-Apps-2563eb"></a>
  <a href="core/rollup.rs"><img alt="Rust and WebAssembly" src="https://img.shields.io/badge/Rust-WebAssembly-654fc1"></a>
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="#install-with-one-prompt">Install with one prompt</a> ·
  <a href="#quick-start">Manual setup</a> ·
  <a href="#install-in-codex">Install in Codex</a> ·
  <a href="#data-and-privacy">Data and privacy</a>
</p>

The entire plugin was inspired by [**Agy Powertools**](https://github.com/WhiteBr1ck/agy-powertools). Thanks to [WhiteBr1ck](https://github.com/WhiteBr1ck) and the contributors for bringing usage, cost and model breakdowns together in one view. **Codex PowerTools** is an independent community implementation for Codex, unaffiliated with OpenAI or the original project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img src="docs/images/overview-light.png" alt="Codex PowerTools overview showing token totals, cache hits, estimated cost and activity over time" width="100%">
</picture>

*The interface is in Simplified Chinese. All screenshots use synthetic sessions and fictional projects.*

## Install with one prompt

Send this to Codex or another AI agent that can run commands on your computer.

```text
Install https://github.com/R4iny917/Codex-PowerTools in Codex, verify the installation, and tell me how to open it.
```

## Quick start

You'll need [Node.js 24.2 or later](https://nodejs.org/) and local Codex sessions. The dashboard runs without an API key. The repository includes the compiled WebAssembly module.

```sh
git clone https://github.com/R4iny917/Codex-PowerTools.git
cd Codex-PowerTools
npm ci --ignore-scripts
npm run build
npm start
```

Open the full address printed in your terminal. **Keep it private** because it contains a temporary access token. The preview listens on `127.0.0.1` and shuts down after 45 minutes of inactivity. Press Ctrl+C to stop it sooner.

On Windows, double-click [launch.cmd](launch.cmd) after building to start the server and open your browser.

## Install in Codex

After building, run these commands from the repository root with a Codex CLI that supports plugins. The desktop app needs `node` on its PATH.

```sh
codex plugin marketplace add . --json
codex plugin add codex-powertools@codex-powertools-local --json
codex plugin list --json
```

Restart Codex and look for **Codex PowerTools** in the sidebar or a conversation tab. Availability depends on the host's MCP Apps support and workspace policy. The browser preview uses the same local index and preferences by default.

<details>
<summary>Uninstall the plugin and its local marketplace</summary>

```sh
codex plugin remove codex-powertools@codex-powertools-local
codex plugin marketplace remove codex-powertools-local
```

Your Codex sessions, local index and preferences remain on disk.
</details>

## Explore your usage

In the example below, one model accounts for about **40% of tokens** and **82% of estimated cost**. Select a model or project to narrow the results, then check the ratio of cached input to fresh input and the price of output tokens.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/models-dark.png">
  <img src="docs/images/models-light.png" alt="Side-by-side shares of tokens and estimated cost by model, with activity for five demo projects" width="100%">
</picture>

| Tab | What to look for |
| --- | --- |
| 概览 · Overview | Filter by date, model or project. Compare activity, time to first token and throughput. |
| 用量事件 · Usage | Inspect individual token counts, cache hits and pricing sources. One turn can have several usage events. |
| 错误事件 · Errors | Review failed and interrupted turns separately. |
| 额度 · Limits | Check the latest locally recorded limits and reset times. Snapshots may be stale. |
| 价格 · Prices | Set your own rates per million tokens with an effective date. |
| 设置 · Settings | Choose a default date range, enable auto-refresh or enter a monthly subscription price for comparison. |

### How estimates work

Each event uses the applicable [built-in rates](server/prices.mjs) or your dated overrides. Cached tokens are part of input. Reasoning tokens are part of output.

```text
Estimated USD = (uncached input × input rate
               + cached input × cached rate
               + output × output rate) / 1,000,000
```

Unpriced events still contribute to token totals. Estimates exclude subscription terms, discounts, taxes and additional tool fees. Use your provider's billing records for actual charges.

## Data and privacy

PowerTools reads `sessions/` and `archived_sessions/` under `CODEX_HOME` (default `~/.codex`). Only activity recorded locally appears. Projects are grouped by the last directory name, so identically named folders can merge.

The local SQLite index stores usage metadata such as model names, project labels, timestamps and hashed session identifiers. It omits conversation text, raw tool output and sign-in credentials. The dashboard does not upload session logs. Keep the database, logs and personal screenshots out of public issues.

| Platform | Default data directory |
| --- | --- |
| Windows | `%USERPROFILE%\AppData\Local\CodexPowerTools` |
| Other | `~/.local/share/CodexPowerTools` |

Set `POWERTOOLS_DATA_DIR` to override the storage location.

## Development

```sh
npm run check
npm run build
npm test
```

- To rebuild [the Rust aggregation module](core/rollup.rs), install `rustc` and the `wasm32-unknown-unknown` target, then run `npm run build -- --rust`.
- With Chrome and the `playwright` package available, run `node scripts/qa.mjs` to exercise the browser and embedded MCP app against synthetic data. Add `--docs` to regenerate the screenshots.

See the [plugin guide in Chinese](docs/plugin.md) and [third-party notices](THIRD_PARTY_NOTICES.txt).
