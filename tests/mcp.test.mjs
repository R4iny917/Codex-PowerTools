import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { handle } from '../plugin/mcp.mjs'

const packet = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params })
const invoke = (name, args, api) => handle(packet('tools/call', { name, arguments: args }), api)
const readJSON = rel => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))

test('本地市场与 MCP 配置使用随安装目录移动的启动路径', () => {
  const market = readJSON('../.agents/plugins/marketplace.json')
  const plugin = readJSON('../plugin/plugin.json')
  const cfg = readJSON('../plugin/mcp.json')
  assert.equal(market.plugins[0].name, plugin.name)
  assert.equal(market.plugins[0].source.path, './plugin')
  assert.equal(plugin.version, readJSON('../package.json').version)
  const server = cfg.mcpServers.powertools
  assert.equal(server.type, 'stdio')
  assert.equal(server.command, 'node')
  assert.equal(server.args.at(-1), '${PLUGIN_ROOT}/mcp.mjs')
})

test('stdio 可响应两代 MCP 握手，通知无回包，错误行后继续接收请求', () => {
  const input = [
    packet('initialize', { protocolVersion: '2025-11-25' }, 0),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    packet('server/discover', {}, 'current'),
    'broken',
    packet('ping', {}, 3),
    packet('tools/list', {}, 4)
  ].map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('\r\n') + '\r\n'
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../plugin/mcp.mjs', import.meta.url))], {
    encoding: 'utf8', input, timeout: 6000, windowsHide: true
  })
  assert.equal(run.status, 0, run.stderr)
  const responses = run.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(responses.map(r => r.id), [0, 'current', null, 3, 4])
  assert.equal(responses[0].result.protocolVersion, '2025-11-25')
  assert.equal(responses[1].result.resultType, 'complete')
  assert(responses[1].result.supportedVersions.includes('2026-07-28'))
  assert.equal(responses[1].result.cacheScope, 'private')
  assert.equal(responses[1].result.ttlMs, 0)
  assert.equal(responses[2].error.code, -32700)
  assert.equal(responses[4].result.tools.length, 3)
})

test('两个入口共享同一 HTML 资源，打开界面不会预先返回私人统计', async () => {
  const { tools } = (await handle(packet('tools/list'))).result
  assert(tools.every(t => t._meta.ui.visibility.join() === 'app'))
  const open = tools.find(t => t.name === 'powertools_open')
  assert.deepEqual(open._meta['openai/ui'].entrypoints, [{ type: 'global' }, { type: 'thread' }])
  assert.deepEqual(open._meta.ui.entrypoints, open._meta['openai/ui'].entrypoints)
  const result = await invoke(open.name, {}, () => assert.fail('入口不应启动扫描'))
  assert.deepEqual(result.result.content, [])
  assert.equal(result.result.structuredContent, undefined)
  const { resources } = (await handle(packet('resources/list'))).result
  const { uri } = resources[0]
  assert.equal(uri, open._meta.ui.resourceUri)
  const html = '<h1>本机用量</h1>'
  const view = await handle(packet('resources/read', { uri }), undefined, () => html)
  assert.equal(view.result.contents[0].text, html)
  assert.equal(view.result.contents[0].mimeType, 'text/html;profile=mcp-app')
  assert.equal(view.result.contents[0]._meta['openai/ui'].preferredDisplayMode, 'fullscreen')
  assert.deepEqual(view.result.contents[0]._meta.ui.csp.connectDomains, [])
  const bad = await handle(packet('resources/read', { uri: 'file:///private' }), undefined, () => assert.fail())
  assert.equal(bad.error.code, -32002)
})

test('数据与偏好分开路由，拒绝越界操作和带参数的通知', async () => {
  const { tools } = (await handle(packet('tools/list'))).result
  const read = tools.find(t => t.name === 'powertools_data')
  const save = tools.find(t => t.name === 'powertools_save')
  assert(read.annotations.readOnlyHint)
  assert.equal(save.annotations.readOnlyHint, false)
  const calls = []
  const api = async (action, params) => {
    calls.push({ action, params })
    return { count: 42 }
  }
  const params = { range: 'today' }
  const reply = await invoke(read.name, { action: 'summary', params }, api)
  assert.deepEqual(reply.result.structuredContent, { count: 42 })
  assert.deepEqual(reply.result.content, [])
  assert.deepEqual(calls, [{ action: 'summary', params }])
  await invoke(save.name, { action: 'save', params: {} }, api)
  assert.equal(calls[1].action, 'save')
  for (const [name, args] of [
    [save.name, { action: 'summary' }], [read.name, { action: 'save' }],
    [read.name, { action: 'refresh', params: [] }], [read.name, { action: 'events', extra: true }],
    ['unknown', {}]
  ]) {
    assert.equal((await invoke(name, args, api)).error.code, -32602)
  }
  const notification = packet('tools/call', { name: save.name, arguments: { action: 'save' } })
  delete notification.id
  assert.equal(await handle(notification, api), null)
  assert.equal(calls.length, 2)
})

test('后台失败不会向调用方泄漏内部错误细节', async () => {
  const error = await invoke('powertools_data', { action: 'summary' }, () => {
    throw new Error('PRIVATE_DIAGNOSTIC')
  })
  assert.equal(error.result.isError, true)
  assert(!JSON.stringify(error).includes('PRIVATE_DIAGNOSTIC'))
})
