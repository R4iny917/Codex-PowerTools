import assert from 'node:assert/strict'
import test from 'node:test'
import { PRICES, quote } from '../server/prices.mjs'

const event = {
  model: 'gpt-6.3-astra',
  ts: new Date(2026, 11, 20).getTime(),
  input: 1_000_000,
  cached: 900_000,
  output: 10_000
}

test('公开价目按模型唯一，并保留美元单价来源', () => {
  assert.equal(new Set(PRICES.map(p => p.model)).size, PRICES.length)
  for (const rate of PRICES) {
    assert.match(rate.url, /^https:\/\/(help|developers)\.openai\.com\//)
    assert.equal(rate.since, '')
    assert.ok([rate.input, rate.cached, rate.output].every(v => Number.isFinite(v) && v >= 0))
    assert.equal(quote({ ...event, input: 0, cached: 0, model: rate.model }).cost, rate.output * 0.01)
  }
})

test('Codex 以 ChatGPT 登录时无长上下文附加费，推理和缓存各只计入一次', () => {
  const price = quote({ ...event, reasoning: 7_000 })
  assert.equal(price.cost, 1.56)
  assert.equal(price.saved, 6.84)
  assert.equal(price.rate.input, 8)
  assert.equal(quote({ ...event, input: 1, cached: 1, output: 0 }).cost, 0.4 / 1_000_000)
})

test('未定价、免费安全预检和收费代码审查三者可区分', () => {
  for (const model of ['', 'gpt-6.3-astra-preview', 'gpt-5.4-2026-04-01', 'gpt-5.3-codex-spark', 'vendor/gpt-5']) {
    assert.deepEqual(quote({ ...event, model }), { cost: null, saved: null, rate: null })
  }
  const safety = quote({ ...event, model: 'codex-auto-review' })
  assert.equal(safety.cost, 0)
  assert.equal(safety.saved, 0)
  assert.ok(safety.rate.free)
  assert.ok(quote({ ...event, model: 'gpt-5.3-codex' }).cost > 0)
})

test('精确快照和 API 长上下文阈值计入缓存部分，短模型不会混淆', () => {
  const model = 'gpt-5.4-2026-03-05'
  const short = quote({ ...event, model, input: 272_000, cached: 250_000 })
  const long = quote({ ...event, model, input: 272_001, cached: 250_000 })
  assert.equal(short.rate.model, 'gpt-5.4')
  assert.equal(short.rate.input, 2.5)
  assert.equal(long.rate.input, 5)
  assert.equal(long.rate.cached, 0.5)
  assert.equal(long.rate.output, 22.5)
  assert.equal(quote({ ...event, model: 'gpt-5.4-mini-2026-03-17' }).rate.input, 0.75)
  assert.equal(quote({ ...event, model: 'gpt-5.4' }).rate.input, 5)
  assert.equal(quote({ ...event, model: 'gpt-5.4', input: 250_000, cached: 0 }).rate.input, 2.5)
})

test('价格按本地生效日期选择，不倒灌未来价格，不依赖输入顺序', () => {
  const rate = { model: event.model, input: 2, cached: 0.5, output: 3, since: '2026-12-20' }
  const overrides = [
    { ...rate, since: '2026-12-21', input: 10 },
    rate,
    { ...rate, since: '2026-12-01', input: 1 },
    { ...rate, since: '2026-12-32', input: 100 }
  ]
  assert.equal(quote(event, overrides).rate.input, 2)
  assert.equal(quote({ ...event, ts: event.ts - 1 }, overrides).rate.input, 1)
  assert.equal(quote({ ...event, ts: new Date(2026, 10, 30).getTime() }, overrides).rate.input, 8)
  assert.equal(quote(event, [{ ...rate, since: '2026-02-29' }]).rate.input, 8)
  assert.equal(quote(event, [{ ...rate, since: '2026-01-01', input: -1 }]).rate.input, 8)
  assert.equal(quote(event, [{ ...rate, since: '', input: 0, output: 0, cached: 0 }]).cost, 0)
})

test('自定义价格仅适用于给定的模型，缺失数字或错误计量不记零', () => {
  const special = { model: 'local.model', input: 3, cached: 0.5, output: 7, since: '2026-12-20' }
  assert.equal(quote({ ...event, model: special.model }, [special]).cost, 0.82)
  assert.equal(quote({ ...event, model: special.model, ts: event.ts - 1 }, [special]).cost, null)
  for (const invalid of [{ input: NaN }, { output: -1 }, { output: 1.2 }, { cached: null }, { cached: event.input + 1 }]) {
    const { cost, saved } = quote({ ...event, ...invalid })
    assert.equal(cost, null)
    assert.equal(saved, null)
  }
})
