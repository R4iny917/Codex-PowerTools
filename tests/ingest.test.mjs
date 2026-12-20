import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, copyFileSync, rmSync, renameSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { syncIndex } from '../server/ingest.mjs'

function fixture(t) {
  const base = fileURLToPath(new URL('./', import.meta.url))
  const home = mkdtempSync(join(base, '.ingest-'))
  const db = new DatabaseSync(':memory:')
  const sessions = join(home, 'sessions', '2026', '12', '20')
  const archived = join(home, 'archived_sessions')
  mkdirSync(sessions, {recursive: true})
  mkdirSync(archived)
  t.after(() => {
    db.close()
    assert.ok(home.startsWith(join(base, '.ingest-')))
    rmSync(home, {recursive: true, force: true})
  })
  const file = join(sessions, 'rollout-a.jsonl')
  return {db, home, file, archived, sync: () => syncIndex(db, home),
    write: (...rows) => writeFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join('')),
    add: (...rows) => appendFileSync(file, rows.map(row => JSON.stringify(row) + '\n').join('')),
    rows: sql => db.prepare(sql).all().map(r => ({...r})),
  }
}

const date = n => new Date(Date.UTC(2026, 11, 20, 1, n, 0)).toISOString()
const event = (n, type, payload = {}) => ({timestamp: date(n), type, payload})
const msg = (n, type, attrs = {}) => event(n, 'event_msg', {type, ...attrs})
const meta = event(0, 'session_meta', {cwd: 'D:\\projects\\新项目', id: 'secret-session-uuid', base_instructions: 'SECRET_PRIVATE_TEXT'})
const context = event(1, 'turn_context', {turn_id: 'secret-turn-uuid', model: 'gpt-6.3-astra', effort: 'high'})
const count = (n, input, cached, output, reason = 0) => ({
  input_tokens: input, cached_input_tokens: cached, output_tokens: output,
  reasoning_output_tokens: reason, total_tokens: n,
})
const sample = count(105, 100, 80, 5, 3)
const token = (n, total, last = total, quota = null) =>
  msg(n, 'token_count', {info: {total_token_usage: total, last_token_usage: last, model_context_window: 5000}, rate_limits: quota})

test('usage events, quotas and completed turns are independent and do not duplicate tokens', t => {
  const f = fixture(t)
  const rates = {primary: {used_percent: 32.75, window_minutes: 10080, resets_at: 1800000000},
    secondary: {used_percent: 3, window_minutes: 300, resets_at: 1800000000000}}
  f.write(meta, msg(1, 'task_started', {turn_id: 'secret-turn-uuid'}), context,
    token(2, sample), token(3, sample, sample, rates), token(4, count(210, 200, 160, 10, 6), sample),
    token(5, count(210, 200, 160, 10, 6), sample, {...rates, limit_id: 'different-service'}),
    msg(6, 'task_complete', {turn_id: 'secret-turn-uuid', duration_ms: 500, time_to_first_token_ms: 123, last_agent_message: 'SECRET_PRIVATE_TEXT'}))
  const s = f.sync()
  assert.equal(s.changed, 1)
  assert.equal(s.errors, 0)
  assert.deepEqual(f.rows('SELECT SUM(total) t, SUM(input) i, SUM(cached) c, SUM(output) o, SUM(reasoning) r FROM usage'),
    [{t: 210, i: 200, c: 160, o: 10, r: 6}])
  assert.deepEqual(f.rows('SELECT DISTINCT model,project,effort,contextWindow,status FROM usage'),
    [{model: 'gpt-6.3-astra', project: '新项目', effort: 'high', contextWindow: 5000, status: 'recorded'}])
  assert.deepEqual(f.rows('SELECT status,durationMs,ttftMs FROM turns'), [{status:'success', durationMs:500, ttftMs:123}])
  assert.deepEqual(f.rows('SELECT used,minutes,resets,bucket FROM quota ORDER BY bucket'), [
    {used: 32.75, minutes: 10080, resets: 1800000000000, bucket: 'primary'},
    {used: 3, minutes: 300, resets: 1800000000000, bucket: 'secondary'},
  ])
  const clean = f.sync()
  assert.equal(clean.bytes, 0)
  assert.equal(clean.changed, 0)
})

test('append, split UTF-8, partial JSON, repeated counter, malformed line and rewrite', t => {
  const f = fixture(t)
  f.write(meta, context, token(1, sample))
  f.sync()
  const beginSize = readFileSync(f.file).length
  const next = Buffer.from(JSON.stringify(event(2, 'turn_context', {cwd:'D:/其它项目', model:'gpt-6.2-sol'})))
  const cut = next.indexOf('项') + 1
  appendFileSync(f.file, next.subarray(0, cut))
  f.sync()
  appendFileSync(f.file, next.subarray(cut))
  appendFileSync(f.file, '\n{"type":"event_msg","payload":{"type":"token_count"}\n')
  f.add(token(2, sample), token(3, count(210, 200, 160, 10, 6), null))
  const changes = f.sync()
  assert.equal(changes.malformed, 1)
  assert.equal(changes.bytes, readFileSync(f.file).length - beginSize)
  assert.deepEqual(f.rows('SELECT project,total,detail FROM usage ORDER BY ts'),
    [{project:'新项目', total:105, detail:''}, {project:'其它项目', total:105, detail:'delta'}])
  f.write(meta, token(2, count(99,98,50,1)))
  f.sync()
  assert.deepEqual(f.rows('SELECT total FROM usage'), [{total:99}])
  f.write(meta, event(1, 'response_item', {content:'a'.repeat(4 * 1024 * 1024)}), context)
  appendFileSync(f.file, JSON.stringify(token(3, sample)))
  f.sync()
  assert.deepEqual(f.rows('SELECT total,model FROM usage'), [{total:105, model:'gpt-6.3-astra'}])
})

test('subagent copied parent history, cumulative reset and shifted fork baseline are not billed twice', t => {
  const f = fixture(t)
  const rolled = count(700, 650, 500, 50)
  f.write(event(0,'session_meta',{id:'child',parent_thread_id:'parent',cwd:'D:/child',subagent_history_start_ordinal:5}),
    meta, context, token(2, rolled), msg(3, 'task_complete'),
    event(4,'turn_context',{model:'gpt-6.3-astra'}), token(5, rolled),
    token(6, count(805,750,580,55,3), sample),
    event(7, 'compacted', {replacement_history: ['SECRET_PRIVATE_TEXT']}),
    token(8, count(6, 5, 0, 1)), token(9, count(6, 5, 0, 1)))
  f.sync()
  assert.deepEqual(f.rows('SELECT project,total FROM usage ORDER BY ts'), [{project:'child',total:105},{project:'child',total:6}])
  assert.deepEqual(f.rows('SELECT * FROM turns'), [])
  f.write(event(6, 'session_meta', {id:'fork',forked_from_id:'parent',cwd:'D:/branch',forked_from_ordinal_exclusive:500}),
    token(2, rolled), token(8, count(805,750,580,55,3), sample))
  f.sync()
  assert.deepEqual(f.rows('SELECT total FROM usage'), [{total:105}])
})

test('errors, interruption and tool output are classified without storing raw messages', t => {
  const f = fixture(t)
  f.write(meta, context, token(1, sample),
    event(2, 'response_item', {type:'function_call_output', output:'error SECRET_PRIVATE_TEXT'}),
    msg(3, 'error', {message:'SECRET_PRIVATE_TEXT', codex_error_info:'untrusted_secret'}),
    msg(4, 'task_started', {turn_id:'second-turn'}), msg(5,'turn_aborted',{turn_id:'second-turn',reason:'untrusted_secret'}),
    msg(6,'turn_aborted',{turn_id:'second-turn'}))
  f.sync()
  assert.deepEqual(f.rows('SELECT status,total FROM usage ORDER BY ts'),
    [{status:'recorded',total:105},{status:'error',total:0},{status:'aborted',total:0}])
  assert.deepEqual(f.rows('SELECT status FROM turns ORDER BY ts'),[{status:'error'},{status:'aborted'}])
  for (const table of ['scan_files','usage','turns','quota'])
    assert.doesNotMatch(JSON.stringify(f.rows('SELECT * FROM '+table)), /SECRET_PRIVATE_TEXT|secret-session|secret-turn|untrusted_secret|second-turn|projects|rollout-a/i)
})

test('a fork closing an inherited parent turn does not create a spurious aborted task', t => {
  const f = fixture(t)
  f.write(event(3,'session_meta',{id:'child',forked_from_id:'parent',timestamp:date(3)}),
    msg(3,'turn_aborted',{turn_id:'parent-turn',started_at:Date.parse(date(1))/1000}),
    msg(4,'task_started',{turn_id:'own-turn',started_at:Date.parse(date(4))/1000}),
    msg(5,'turn_aborted',{turn_id:'own-turn',started_at:Date.parse(date(4))/1000}))
  f.sync()
  assert.deepEqual(f.rows('SELECT status,ts FROM turns'), [{status:'aborted',ts:Date.parse(date(5))}])
  assert.deepEqual(f.rows('SELECT status,ts FROM usage'), [{status:'aborted',ts:Date.parse(date(5))}])
})

test('moving to archive, duplicated archive, and removing original do not leave stale totals', t => {
  const f = fixture(t)
  f.write(meta, context, token(2, sample))
  f.sync()
  const archive = join(f.archived, 'rollout-a.jsonl')
  copyFileSync(f.file, archive)
  assert.equal(f.sync().files, 1)
  renameSync(f.file, join(f.home, 'old-a.txt'))
  f.sync()
  assert.deepEqual(f.rows('SELECT total FROM usage'), [{total:105}])
  renameSync(archive, join(f.home, 'old-b.txt'))
  assert.equal(f.sync().removed, 1)
  assert.deepEqual(f.rows('SELECT * FROM usage'), [])
})

test('renamed archive copy shares a session with a canonical rollout and is counted once', t => {
  const f = fixture(t)
  const id = '11111111-2222-3333-4444-555555555555'
  const copy = join(f.archived, 'rollout-backup.jsonl')
  const live = join(f.home, 'sessions', 'rollout-2026-12-20T02-15-34-' + id + '.jsonl')
  f.write(event(0, 'session_meta', {session_id:'shared-parent', id, cwd:'D:\\', runtime_workspace_roots:['D:\\','C:/private/.codex/visualizations/example']}),
    event(1,'turn_context',{model:'gpt-6.3-astra', cwd:'D:\\'}), token(2,sample))
  renameSync(f.file, live)
  copyFileSync(live, copy)
  assert.equal(f.sync().files, 1)
  assert.deepEqual(f.rows('SELECT project,total FROM usage'), [{project:'D:',total:105}])
  appendFileSync(live, JSON.stringify(token(3, count(210,200,160,10,6),sample))+'\n')
  assert.equal(f.sync().files, 1)
  assert.deepEqual(f.rows('SELECT sum(total) n FROM usage'), [{n:210}])
})

test('last-only counts dedupe exact repeats, missing counters leave no fake requests', t => {
  const f=fixture(t)
  f.write(meta, context, msg(1, 'token_count', {info:null}), token(2, null, sample), token(2, null, sample),
    token(3, null, sample), token(4, count(6000,6000,0,0), null))
  f.sync()
  assert.deepEqual(f.rows('SELECT total FROM usage'), [{total:105},{total:105}])
})

test('two index clients share one WAL safely across incremental updates', t => {
  const f = fixture(t)
  f.write(meta, context, token(2, sample))
  const path = join(f.home, 'local.sqlite')
  const writer = new DatabaseSync(path)
  const reader = new DatabaseSync(path)
  try {
    for (const conn of [writer, reader]) conn.exec('PRAGMA busy_timeout=2000; PRAGMA journal_mode=WAL')
    assert.equal(syncIndex(writer, f.home).changed, 1)
    assert.equal(syncIndex(reader, f.home).changed, 0)
    reader.exec('BEGIN')
    const sum = reader.prepare('SELECT sum(total) n FROM usage')
    assert.equal(sum.get().n, 105)
    f.add(token(3, count(210, 200, 160, 10, 6), sample))
    assert.equal(syncIndex(writer, f.home).changed, 1)
    assert.equal(sum.get().n, 105)
    reader.exec('COMMIT')
    assert.equal(sum.get().n, 210)
    assert.equal(syncIndex(reader, f.home).bytes, 0)
  } finally {
    reader.close()
    writer.close()
  }
})
