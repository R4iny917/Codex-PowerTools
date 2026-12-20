import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

const { version } = JSON.parse(readFileSync(new URL('./plugin.json', import.meta.url), 'utf8'))
const icon = readFileSync(new URL('./assets/icon-dark.svg', import.meta.url)).toString('base64')
const icons = [{ src: 'data:image/svg+xml;base64,' + icon, mimeType: 'image/svg+xml', sizes: ['any'] }]
const serverInfo = { name: 'codex-powertools', title: 'Codex PowerTools', version, icons }
const capabilities = { tools: {}, resources: {} }
const cacheable = { cacheScope: 'private', ttlMs: 0 }
const legacyVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const resource = {
  name: 'codex-powertools-dashboard',
  title: 'Codex PowerTools',
  uri: 'ui://codex-powertools/dashboard-' + version + '.html',
  mimeType: 'text/html;profile=mcp-app'
}
const entrypoints = [{ type: 'global' }, { type: 'thread' }]
const appOnly = { visibility: ['app'] }
const display = { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' }
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }

function dataTool(name, title, actions, write = false) {
  return {
    name, title, description: title,
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { action: { type: 'string', enum: actions }, params: { type: 'object' } },
      required: ['action']
    },
    annotations: write ? { readOnlyHint: false, destructiveHint: false, openWorldHint: false } : readOnly,
    _meta: { ui: appOnly }
  }
}

const tools = [
  {
    name: 'powertools_open', title: 'Codex PowerTools', icons,
    description: '打开本机用量概览，按模型和项目查看 Token、缓存及估算费用。',
    annotations: readOnly,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { ...appOnly, resourceUri: resource.uri, entrypoints },
      'openai/ui': { entrypoints },
      'openai/outputTemplate': resource.uri
    }
  },
  dataTool('powertools_data', '读取本机用量统计和偏好', ['summary', 'events', 'settings', 'refresh']),
  dataTool('powertools_save', '保存用量统计本地价格和偏好', ['save'], true)
]

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const html = () => readFile(new URL('./dist/index.html', import.meta.url), 'utf8')
const runApi = async (action, params) => (await import('./server/api.mjs')).api(action, params)

export async function handle(request, api = runApi, readUi = html) {
  const id = request?.id ?? null
  const ok = result => ({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } })
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
  const invalid = () => fail(-32602, '参数无效')
  if (!object(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
      (id !== null && typeof id !== 'number' && typeof id !== 'string')) {
    return fail(-32600, '请求格式无效')
  }
  if (id === null) return null
  const { method, params = {} } = request
  if (!object(params)) return invalid()
  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: legacyVersions.includes(params.protocolVersion) ? params.protocolVersion : legacyVersions[0],
        capabilities, serverInfo
      })
    case 'server/discover':
      return ok({
        ...cacheable, supportedVersions: ['2026-07-28', ...legacyVersions], capabilities,
        _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo }
      })
    case 'ping': return ok({})
    case 'tools/list': return ok({ ...cacheable, tools })
    case 'resources/list': return ok({ ...cacheable, resources: [resource] })
    case 'resources/templates/list': return ok({ ...cacheable, resourceTemplates: [] })
    case 'resources/read': {
      if (params.uri !== resource.uri) return fail(-32002, '未找到指定资源')
      try {
        return ok({
          ...cacheable,
          contents: [{
            uri: resource.uri, mimeType: resource.mimeType, text: await readUi(),
            _meta: {
              ui: { ...display, csp: { connectDomains: [], resourceDomains: [], frameDomains: [] } },
              'openai/ui': display
            }
          }]
        })
      } catch {
        return fail(-32603, '缺少概览页面，请重新构建并安装插件。')
      }
    }
    case 'tools/call': {
      const tool = tools.find(item => item.name === params.name)
      if (!tool) return invalid()
      const args = params.arguments === undefined ? {} : params.arguments
      if (!object(args) || Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) {
        return invalid()
      }
      if (tool.name === 'powertools_open') return ok({ content: [] })
      if (!tool.inputSchema.properties.action.enum.includes(args.action) ||
          (args.params !== undefined && !object(args.params))) return invalid()
      try {
        const data = await api(args.action, args.params ?? {})
        if (!object(data)) throw new Error()
        return ok({ content: [], structuredContent: data })
      } catch {
        const text = args.action === 'save'
          ? '未保存设置，请检查价格和偏好是否有效。'
          : '无法读取本机用量，请检查插件文件与本机数据目录权限。'
        return ok({ isError: true, content: [{ type: 'text', text }] })
      }
    }
    default: return fail(-32601, '不支持此方法')
  }
}

if (import.meta.main) {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue
    let response
    try {
      response = await handle(JSON.parse(line))
    } catch {
      response = { jsonrpc: '2.0', id: null, error: { code: -32700, message: '无效的 JSON' } }
    }
    if (response && !process.stdout.write(JSON.stringify(response) + '\n')) await once(process.stdout, 'drain')
  }
}
