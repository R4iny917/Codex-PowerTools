const CODEX = 'https://help.openai.com/en/articles/20001415-chatgpt-rate-card-for-enterprise-usd-pricing'
const API = 'https://developers.openai.com/api/docs/models/'

function codex(model, input, cached, output, extra) {
  return { model, input, cached, output, since: '', source: 'Codex 标准美元价', url: CODEX, ...extra }
}

function api(model, input, cached, output, snapshot, long) {
  const rate = { model, input, cached, output, since: '', source: 'API 标准参考价', url: API + model }
  if (snapshot) rate.snapshot = model + '-' + snapshot
  if (long) rate.long = long
  return rate
}

export const PRICES = [
  codex('gpt-6.3-astra', 8, 0.4, 40),
  codex('gpt-6.2-astra', 8, 0.4, 40),
  codex('gpt-6.2-sol', 2, 0.1, 10),
  codex('gpt-6.2-sol-work', 2, 0.1, 10),
  codex('gpt-6.1-sol', 2, 0.1, 10),
  codex('gpt-6.1-terra', 1, 0.05, 5),
  codex('gpt-6-astra', 10, 1, 50),
  codex('gpt-6-sol', 2, 0.2, 10),
  codex('gpt-6-luna', 0.1, 0.01, 0.5),
  codex('gpt-5.6-sol', 5, 0.5, 30),
  codex('gpt-5.6-terra', 2, 0.2, 12),
  codex('gpt-5.6-luna', 0.2, 0.02, 1.2),
  codex('gpt-5.3-codex', 1.75, 0.175, 14),
  codex('gpt-5.2', 1.75, 0.175, 14, { snapshot: 'gpt-5.2-2025-12-11' }),
  codex('codex-auto-review', 0, 0, 0, { free: true, source: 'Codex 安全预检 · 免费' }),
  api('gpt-5.5', 5, 0.5, 30, '2026-04-23', { input: 10, cached: 1, output: 45 }),
  api('gpt-5.4', 2.5, 0.25, 15, '2026-03-05', { input: 5, cached: 0.5, output: 22.5 }),
  api('gpt-5.4-mini', 0.75, 0.075, 4.5, '2026-03-17'),
  api('gpt-5.4-nano', 0.2, 0.02, 1.25, '2026-03-17'),
  api('gpt-5.2-codex', 1.75, 0.175, 14),
  api('gpt-5.1-codex-max', 1.25, 0.125, 10),
  api('gpt-5.1-codex', 1.25, 0.125, 10),
  api('gpt-5.1-codex-mini', 0.25, 0.025, 2),
  api('gpt-5.1', 1.25, 0.125, 10, '2025-11-13'),
  api('gpt-5-codex', 1.25, 0.125, 10),
  api('gpt-5', 1.25, 0.125, 10, '2025-08-07'),
  api('gpt-5-mini', 0.25, 0.025, 2, '2025-08-07'),
  api('gpt-5-nano', 0.05, 0.005, 0.4, '2025-08-07'),
  api('codex-mini-latest', 1.5, 0.375, 6)
]

const byModel = new Map()
for (const rate of PRICES) {
  byModel.set(rate.model, rate)
  if (rate.snapshot) byModel.set(rate.snapshot, rate)
}

function applies(since, ts) {
  if (since === '') return true
  if (typeof since !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(since) || !Number.isFinite(ts)) return false
  const midnight = new Date(since + 'T00:00:00')
  return midnight.getDate() === Number(since.slice(-2)) && ts >= midnight.getTime()
}

function selectRate({ model, ts, input }, overrides) {
  if (typeof model !== 'string' || !model.trim()) return null
  const key = model.trim().toLowerCase()
  const base = byModel.get(key)
  let chosen
  for (const row of overrides) {
    if (typeof row?.model !== 'string') continue
    const name = row.model.trim().toLowerCase()
    if (name !== key && name !== base?.model) continue
    const since = row.since ?? ''
    if (!applies(since, ts)) continue
    if (![row.input, row.cached, row.output].every(v => Number.isFinite(v) && v >= 0)) continue
    if (chosen && (chosen.since > since || (chosen.since === since && chosen.model === key && name !== key))) continue
    chosen = { model: name, since, input: row.input, cached: row.cached, output: row.output, source: '自定义', url: '' }
  }
  if (chosen) return chosen
  if (base?.long && input > 272_000) return { ...base, ...base.long, source: 'API 长上下文参考价' }
  return base ?? null
}

export function quote(event, overrides = []) {
  const { input, cached, output } = event
  const rate = selectRate(event, overrides)
  if (!rate || ![input, cached, output].every(n => Number.isSafeInteger(n) && n >= 0) || cached > input) {
    return { cost: null, saved: null, rate }
  }
  const cost = ((input - cached) * rate.input + cached * rate.cached + output * rate.output) / 1_000_000
  const saved = cached * (rate.input - rate.cached) / 1_000_000
  if (!Number.isFinite(cost) || !Number.isFinite(saved)) return { cost: null, saved: null, rate }
  return { cost, saved, rate }
}
