# Codex PowerTools 本地插件

PowerTools 使用本机 Node.js 和 MCP 标准输入输出通道。桌面端可通过侧栏打开整页概览，也可在会话中选择内容标签。两个入口共用同一份界面，筛选不会自动限定到当前会话。是否显示入口取决于桌面版本和工作区的插件策略。

## 安装

在[下载源码](../README.md#快速开始)后进入项目根目录。需要 Node.js 24.2 或更高版本，且桌面端启动时能在 PATH 找到 `node`。仓库已包含预编译的 WebAssembly 模块，常规构建无需安装 Rust。已按快速开始完成构建的用户可直接添加本地市场。

```powershell
npm ci --ignore-scripts
npm run build
node --test tests/mcp.test.mjs
```

使用支持插件命令的 Codex CLI 添加本地市场并安装。先保存工作，再重启桌面应用，以便应用检查本地插件。

```powershell
codex plugin marketplace add . --json
codex plugin add codex-powertools@codex-powertools-local --json
```

桌面端支持项目市场时，也可在本项目的插件目录中选择「Codex PowerTools 本地插件」，找到「Codex PowerTools」并安装。不要把 `plugin/` 单独当作市场目录，市场清单在项目根目录的 `.agents/plugins/marketplace.json`。

## 验证与排查

- `codex plugin list --json` 中应能找到 `codex-powertools@codex-powertools-local`。安装会复制插件目录，改动源文件后需重新构建并刷新客户端中的插件。
- MCP 服务名为 `powertools`，工具 `powertools_open` 声明 `global` 和 `thread` 两种入口。资源格式为 `text/html;profile=mcp-app`。可在已安装插件的桌面端尝试打开 `codex://plugins/codex-powertools@codex-powertools-local/app/powertools_open`。
- 若本机 CLI 尚未加入 PATH，使用本机 Codex CLI 可执行文件的完整路径运行同样的命令。若插件已启用但桌面端无入口，可先在项目根目录运行 `npm start`，在本机浏览器访问命令显示的完整地址。该地址包含临时访问凭证，请勿分享。
- 桌面入口可用性和 MCP 协议连通性是两项独立验证。工具发现成功只代表宿主拿到了入口信息，最终还要在界面上确认显示、筛选与刷新。

## 数据边界

插件入口仅加载界面。三个工具的可见性均设为 `app`。宿主执行该可见性策略时，工具不会出现在模型调用列表中。读取统计和刷新本地索引通过 `powertools_data`，写入价格、订阅金额和显示偏好通过 `powertools_save`。界面使用 `structuredContent` 接收结果，不把统计打包为对话消息。可见性由宿主实施，能够手动运行本地服务的程序同样能读到其结果。

## 卸载

```powershell
codex plugin remove codex-powertools@codex-powertools-local
codex plugin marketplace remove codex-powertools-local
```

以上操作移除插件及其市场注册，应用本地统计数据库与原始会话文件独立保存。

参考 [OpenAI 本地插件安装](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually) 和 [OpenAI MCP App 入口规范](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#mcp-app-entrypoints)。
