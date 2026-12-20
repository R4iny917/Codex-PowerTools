import { createHash, randomUUID } from 'node:crypto'
import { openSync, closeSync, fstatSync, readSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const schema = `
  CREATE TABLE IF NOT EXISTS scan_files (
    fileId TEXT PRIMARY KEY, revision TEXT NOT NULL, size INTEGER NOT NULL,
    mtime REAL NOT NULL, identity TEXT NOT NULL, checkpoint TEXT NOT NULL,
    offset INTEGER NOT NULL, meta TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS usage (
    ts INTEGER NOT NULL, session TEXT NOT NULL, project TEXT NOT NULL,
    model TEXT NOT NULL, effort TEXT NOT NULL, input INTEGER NOT NULL,
    cached INTEGER NOT NULL, output INTEGER NOT NULL, reasoning INTEGER NOT NULL,
    total INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL,
    contextWindow INTEGER, turn TEXT, fileId TEXT NOT NULL, seq INTEGER NOT NULL,
    PRIMARY KEY (fileId,seq)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS usage_time ON usage(ts);
  CREATE TABLE IF NOT EXISTS turns (
    ts INTEGER NOT NULL, session TEXT NOT NULL, turn TEXT NOT NULL,
    project TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL,
    status TEXT NOT NULL, durationMs INTEGER, ttftMs INTEGER,
    fileId TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(fileId,seq)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS turns_time ON turns(ts);
  CREATE TABLE IF NOT EXISTS quota (
    ts INTEGER NOT NULL, bucket TEXT NOT NULL, minutes INTEGER, used REAL NOT NULL,
    resets INTEGER, fileId TEXT NOT NULL, seq INTEGER NOT NULL,
    PRIMARY KEY(fileId,seq,bucket)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS quota_time ON quota(ts);
`

const signature = input => createHash('sha256').update(input).digest('hex').slice(0, 20)
const amount = n => Number.isSafeInteger(n) && n >= 0 ? n : null
const time = t => typeof t === 'string' ? amount(Date.parse(t)) : amount(t) === null ? null : t < 1e11 ? t * 1000 : t
const sensitive = /(?:sk[-_]|bearer\s|eyJ[a-zA-Z0-9_-]{10}|gh[pousr]_|@|\b(?:token|password|api[_-]?key)=)/i

function project(path) {
  if (typeof path !== 'string') return null
  const clean = path.replaceAll('\\', '/').replace(/\/+$/, '')
  if (/^\w:\/users\/[^/]+$|^\/(?:home|users)\/[^/]+$/i.test(clean)) return '个人目录'
  const name = clean.split('/').at(-1)?.trim()
  if (!name || sensitive.test(name) || /[\u0000-\u001f\u202a-\u202e]/.test(name)) return null
  return name.slice(0, 96)
}

function model(name) {
  return typeof name === 'string' && /^[\w.:-]+(?:\/[\w.:-]+)?$/.test(name) &&
    name.length <= 96 && !sensitive.test(name) ? name : 'unknown'
}

function counts(raw) {
  if (!raw) return null
  const input = amount(raw.input_tokens)
  const output = amount(raw.output_tokens)
  if (input === null || output === null) return null
  return {
    input, output, cached: Math.min(input, amount(raw.cached_input_tokens) ?? 0),
    reasoning: Math.min(output, amount(raw.reasoning_output_tokens) ?? 0),
    total: input + output,
  }
}

function delta(current, prev) {
  if (!current || !prev) return null
  const diff = {}
  for (const k of Object.keys(current)) {
    if (current[k] < prev[k]) return null
    diff[k] = current[k] - prev[k]
  }
  return diff.cached <= diff.input && diff.reasoning <= diff.output ? diff : null
}

const terminal = new Map([
  ['task_complete', 'success'], ['turn_complete', 'success'],
  ['error', 'error'], ['turn_failed', 'error'], ['task_failed', 'error'],
  ['turn_aborted', 'aborted'], ['task_aborted', 'aborted'],
])

function issue(p) {
  const code = p.codex_error_info
  if (typeof code === 'string' && ['context_window_exceeded', 'usage_limit_exceeded',
    'server_overloaded', 'internal_server_error', 'unauthorized', 'bad_request',
    'response_stream_disconnected', 'response_too_many_failed_attempts'].includes(code)) return code
  return 'error'
}

function collect(row, seq, s, items) {
  const p = row?.payload
  if (!p || typeof p !== 'object') return
  const t = row.type === 'event_msg' ? p.type : row.type
  const ts = time(row.timestamp)
  if (t === 'session_meta') {
    // A spawned agent may start with a verbatim parent rollout, including a second session_meta.
    if (s.meta) return
    s.meta = true
    s.session = typeof p.id === 'string' && p.id ? signature(p.id) : s.session
    s.project = project(p.cwd) ?? s.project
    s.marker = amount(p.subagent_history_start_ordinal) ?? 0
    s.forkTime = (p.forked_from_id || p.parent_thread_id) ? time(p.timestamp) ?? ts : null
    return
  }
  if (s.line < s.marker || (s.forkTime && ts !== null && ts < s.forkTime)) {
    if (t === 'token_count') s.prev = counts(p.info?.total_token_usage) ?? s.prev
    return
  }
  if (t === 'turn_context' || t === 'task_started' || t === 'turn_started') {
    if (p.turn_id && typeof p.turn_id === 'string') s.turn = signature(p.turn_id)
    else if (t !== 'turn_context') s.turn = signature(s.session + ':' + seq)
    if (t !== 'turn_context') s.start = time(p.started_at) ?? ts
    if (p.model) s.model = model(p.model)
    if (p.effort) s.effort = /^(?:none|minimal|low|medium|high|xhigh|ultra|max)$/.test(p.effort) ? p.effort : ''
    s.window = amount(p.model_context_window) ?? s.window
    s.project = project(p.cwd) ?? s.project
    return
  }
  if (ts === null) return
  if (terminal.has(t)) {
    // Some forks write an artificial abort for a parent turn at creation time.
    const inheritedStart = time(p.started_at)
    if (s.forkTime && !s.turn && s.start === null && inheritedStart !== null && inheritedStart + 1000 < s.forkTime) return
    const turn = typeof p.turn_id === 'string' ? signature(p.turn_id) : s.turn ?? signature(s.session + ':' + seq)
    if (turn === s.lastEnd) return
    s.lastEnd = turn
    const status = terminal.get(t)
    const start = time(p.started_at) ?? s.start
    const end = time(p.completed_at) ?? ts
    const duration = amount(p.duration_ms) ?? (start === null ? null : amount(end - start))
    items.turns.push([ts, s.session, turn, s.project, s.model, s.effort, status, duration,
      amount(p.time_to_first_token_ms), s.fileId, seq])
    if (status !== 'success') items.usage.push([ts, s.session, s.project, s.model, s.effort, 0, 0, 0, 0, 0,
      status, status === 'aborted' ? 'aborted' : issue(p), s.window, turn, s.fileId, seq])
    s.start = null
    return
  }
  if (t !== 'token_count') return
  const q = p.rate_limits
  if (q && (q.limit_id == null || q.limit_id === 'codex')) {
    for (const bucket of ['primary', 'secondary']) {
      const w = q[bucket]
      if (w && Number.isFinite(w.used_percent) && w.used_percent >= 0 && w.used_percent <= 100)
        items.quota.push([ts, bucket, amount(w.window_minutes), w.used_percent, time(w.resets_at), s.fileId, seq])
    }
  }
  const info = p.info
  if (!info) return
  s.window = amount(info.model_context_window) ?? s.window
  const cumulative = counts(info.total_token_usage)
  const old = s.prev
  if (cumulative) {
    s.prev = cumulative
    if (old && cumulative.total === old.total) return
  }
  // Compaction and forks can rebase the cumulative counter. Never bill the inherited baseline.
  const latest = counts(info.last_token_usage)
  const v = latest ?? delta(cumulative, old)
  if (!v?.total) return
  if (!cumulative) {
    const key = [ts, v.input, v.output, v.cached, v.reasoning].join(':')
    if (key === s.lastOnly) return
    s.lastOnly = key
    s.prev = null
  }
  items.usage.push([ts, s.session, s.project, s.model, s.effort, v.input, v.cached, v.output,
    v.reasoning, v.total, 'recorded', latest ? '' : 'delta', s.window, s.turn, s.fileId, seq])
}

function begin(fileId) {
  return {fileId, session: fileId, meta: false, marker: 0, line: 0, project: '未分类', model: 'unknown',
    effort: '', turn: null, start: null, window: null, prev: null, forkTime: null}
}

// Ignore response bodies and large attachments before decoding UTF-8.
const wanted = /"type"\s*:\s*"(?:session_meta|turn_context|token_count|task_started|turn_started|task_complete|turn_complete|turn_aborted|task_aborted|error|turn_failed|task_failed)"/
const maxLine = 2 * 1024 * 1024

function scan(fd, start, size, s, scratch) {
  const items = {usage: [], turns: [], quota: []}
  let offset = start, pos = start, parts = [], len = 0, skipped = false, malformed = 0
  const finish = final => {
    if (!skipped && len) {
      const raw = parts.length === 1 ? parts[0] : Buffer.concat(parts, len)
      const head = raw.toString('latin1', 0, Math.min(512, raw.length))
      if (wanted.test(head) || final) {
        let row
        try { row = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')) }
        catch {
          if (final) return false
          malformed++
        }
        if (row) collect(row, offset, s, items)
      }
    } else if (final) return false
    s.line++
    parts = []
    len = 0
    skipped = false
    return true
  }
  while (pos < size) {
    const n = readSync(fd, scratch, 0, Math.min(size - pos, scratch.length), pos)
    if (!n) throw Error('File truncated during indexing')
    const block = scratch.subarray(0, n)
    let from = 0
    while (from < n) {
      const nl = block.indexOf(10, from)
      const to = nl < 0 ? n : nl
      if (!skipped && to > from) {
        const slice = block.subarray(from, to)
        len += slice.length
        if (len > maxLine || (!parts.length && slice.length >= 512 && !wanted.test(slice.toString('latin1', 0, 512)))) {
          skipped = true
          parts = []
        } else parts.push(nl < 0 ? Buffer.from(slice) : slice)
      }
      if (nl < 0) break
      finish(false)
      from = nl + 1
      offset = pos + from
    }
    pos += n
  }
  if (offset < size && finish(true)) offset = size
  return {items, offset, malformed}
}

function checkpoint(fd, size) {
  const n = Math.min(size, 4096)
  const buf = Buffer.allocUnsafe(n)
  const hash = createHash('sha256')
  for (const pos of size > n ? [0, size - n] : [0]) {
    if (readSync(fd, buf, 0, n, pos) !== n) throw Error('File changed during indexing')
    hash.update(buf)
  }
  return hash.digest('hex')
}

const rolloutName = /^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-([a-f\d-]{36})\.jsonl$/i

function identityFor(full, name) {
  const uuid = rolloutName.exec(name)?.[1]
  if (uuid) return {key: signature(uuid.toLowerCase()), id: signature(name)}
  // A renamed backup can live beside its active rollout. Only inspect its first record.
  const fd = openSync(full, 'r')
  try {
    const initial = Buffer.allocUnsafe(8192)
    const n = readSync(fd, initial, 0, initial.length, 0)
    const end = initial.subarray(0, n).indexOf(10)
    const first = initial.toString('utf8', 0, end === -1 ? n : end)
    const sid = /"type"\s*:\s*"session_meta"/.test(first) && /"id"\s*:\s*"([a-zA-Z0-9._-]{1,128})"/.exec(first)?.[1]
    const key = signature(sid ? sid.toLowerCase() : name)
    return {key, id: signature('alias:' + key)}
  } finally { closeSync(fd) }
}

function inventory(home, stats) {
  const files = new Map()
  function walk(path, depth = 0) {
    let entries
    try { entries = readdirSync(path, {withFileTypes: true}) }
    catch (err) { if (err.code !== 'ENOENT' || depth) stats.errors++; return }
    for (const item of entries) {
      const full = join(path, item.name)
      if (item.isDirectory() && depth < 8) walk(full, depth + 1)
      else if (item.isFile() && item.name.endsWith('.jsonl')) {
        try {
          const {key, id} = identityFor(full, item.name)
          const file = statSync(full)
          if (!files.has(key) || files.get(key).size < file.size)
            files.set(key, {id, full, size: file.size, mtime: file.mtimeMs, identity: 'v2:' + file.ino})
        } catch { stats.errors++ }
      }
    }
  }
  if (!statSync(home).isDirectory()) throw Error('Codex home unavailable')
  walk(join(home, 'sessions'))
  walk(join(home, 'archived_sessions'))
  return new Map(Array.from(files.values(), f => [f.id, f]))
}

export function syncIndex(db, home) {
  const start = performance.now()
  const stats = {files: 0, changed: 0, removed: 0, bytes: 0, errors: 0, malformed: 0, elapsedMs: 0}
  db.exec(schema)
  const prior = new Map(db.prepare('SELECT * FROM scan_files').all().map(f => [f.fileId, f]))
  const files = inventory(home, stats)
  stats.files = files.size
  const exist = db.prepare('SELECT revision FROM scan_files WHERE fileId=?')
  const store = db.prepare('INSERT OR REPLACE INTO scan_files VALUES(?,?,?,?,?,?,?,?)')
  const remove = db.prepare('DELETE FROM scan_files WHERE fileId=?')
  const tables = ['usage', 'turns', 'quota']
  const clear = tables.map(k => db.prepare('DELETE FROM ' + k + ' WHERE fileId=?'))
  const insert = [16, 11, 7].map((n, i) => db.prepare('INSERT INTO ' + tables[i] + ' VALUES(' + Array(n).fill('?').join(',') + ')'))
  const commit = (id, previous, replace, data) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      if (exist.get(id)?.revision === previous?.revision) {
        if (replace) for (const stmt of clear) stmt.run(id)
        if (data) {
          const {file, fingerprint, offset, state, items} = data
          tables.forEach((k, i) => { for (const row of items[k]) insert[i].run(...row) })
          store.run(id, randomUUID(), file.size, file.mtime, file.identity, fingerprint, offset, JSON.stringify(state))
          stats.changed++
        } else {
          remove.run(id)
          stats.removed++
        }
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  let scratch
  for (const [id, file] of files) {
    const old = prior.get(id)
    if (old && old.size === file.size && old.mtime === file.mtime && old.identity === file.identity) continue
    let fd, data, append
    try {
      fd = openSync(file.full, 'r')
      append = old && file.size > old.size && old.identity === file.identity && checkpoint(fd, old.size) === old.checkpoint
      const state = append ? JSON.parse(old.meta) : begin(id)
      const from = append ? old.offset : 0
      const parsed = scan(fd, from, file.size, state, scratch ??= Buffer.allocUnsafe(1024 * 1024))
      const fingerprint = checkpoint(fd, file.size)
      const after = fstatSync(fd)
      if (after.size < file.size || (after.size === file.size && after.mtimeMs !== file.mtime)) throw Error('Concurrent write')
      data = {...parsed, file, state, fingerprint}
      stats.bytes += file.size - from
      stats.malformed += parsed.malformed
    } catch { stats.errors++; continue }
    finally { if (fd !== undefined) closeSync(fd) }
    commit(id, old, !append, data)
  }
  if (!stats.errors) for (const [id, old] of prior) if (!files.has(id)) commit(id, old, true)
  stats.elapsedMs = Math.round(performance.now() - start)
  return stats
}
