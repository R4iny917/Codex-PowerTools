import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rollup,quotaHistory} from '../server/stats.mjs'
import {createApi,interval} from '../server/api.mjs'
import {serve} from '../server/local.mjs'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'

const row={ts:100,project:'A',model:'gpt-6.3-astra',input:1000,cached:700,output:60,reasoning:20,total:1060}
test('Rust aggregation across chunks counts cache once and handles unpriced, free, unknown and idle groups',()=>{
  const rows=[...Array(4097).fill(row),{...row,project:'B',model:'custom'},{...row,ts:999,model:'codex-auto-review'}]
  const r=rollup(rows,[],0,1000,{overrides:[]})
  assert.equal(r.total.count,4099)
  assert.equal(r.total.total,4099*1060)
  assert.equal(r.total.priced,4097)
  assert.equal(r.total.unpriced,1)
  assert.equal(r.total.free,1)
  assert.equal(r.projects[1].cost,null)
  assert(Math.abs(r.total.cost-4097*(300*8+700*0.4+60*40)/1e6)<1e-8)
  assert(Math.abs(r.total.saved-4097*700*7.6/1e6)<1e-8)
  for(const key of ['series','heat'])assert.equal(r[key].reduce((s,a)=>s+a[0],0),r.total.total)
  assert.equal(r.models.reduce((s,m)=>s+m.total,0),r.total.total)
  assert.equal(rollup([],[],0,1000,{overrides:[]}).total.count,0)
})
test('uses actual turn boundaries for latency and approximate output throughput',()=>{
  const a={...row,session:'x',turn:'y'}
  const turns=[{...a,status:'success',ts:400,durationMs:310,ttftMs:101},{...a,turn:'z',ts:500,status:'aborted'}]
  const r=rollup([a,a],turns,0,800,{overrides:[]})
  assert.equal(r.total.success,1);assert.equal(r.total.aborted,1)
  assert.equal(r.total.samples,1);assert.equal(r.total.timedTokens,120)
  assert.equal(r.total.timedMs,310)
})
test('quota groups jitter but keeps real reset boundaries, stale and expired data distinct',()=>{
  const now=Date.now(),q={bucket:'primary',minutes:10080,resets:now+86400000}
  const rows=[{...q,ts:now-50e6,used:99,resets:now-1},...([25,30,35].map((used,i)=>({...q,used,ts:now-(2-i)*3600000,resets:q.resets+i*4000})))]
  const info=quotaHistory(rows,now)[0]
  assert.equal(info.history.length,3)
  assert.equal(info.forecast,now+13*3600000)
  assert.equal(quotaHistory(rows,now+4e6)[0].forecast,null)
  assert(quotaHistory(rows,now+2*86400000)[0].expired)
})
test('local date range is inclusive of start and end dates, rejects invalid dates',()=>{
  const now=+new Date('2026-04-03T18:00:00')
  const a=interval(now,null,{range:'custom',from:'2026-04-01',to:'2026-04-02'})
  assert.equal(a.end,+new Date('2026-04-03T00:00:00'))
  assert.throws(()=>interval(now,null,{range:'custom',from:'2026-02-31',to:'2026-04-02'}))
})
test('filters, persisted user prices, event privacy, and local HTTP access guards',async t=>{
  const dir=mkdtempSync(resolve('tests/.api-'))
  const sample=[{type:'session_meta',payload:{cwd:'D:/Demo',id:'private-id'}},{type:'turn_context',payload:{model:row.model}},{type:'event_msg',timestamp:new Date().toISOString(),payload:{type:'token_count',info:{last_token_usage:{input_tokens:50,output_tokens:20,cached_input_tokens:5}}}}]
  mkdirSync(join(dir,'sessions'))
  writeFileSync(join(dir,'sessions','demo.jsonl'),sample.map(x=>JSON.stringify(x)).join('\n')+'\n')
  const a=createApi(dir,dir)
  const {server,url}=await serve(a.run)
  t.after(()=>{server.close();a.close();if(dir.startsWith(resolve('tests/.api-')))rmSync(dir,{recursive:true,force:true})})
  const {origin,hash}=new URL(url)
  const post=(host,k)=>fetch(origin+'/api',{method:'POST',headers:{origin:host,'x-powertools':k},body:JSON.stringify({action:'summary'})})
  assert.equal((await post('https://example.com',hash.slice(1))).status,403)
  assert.equal((await post(origin,'')).status,403)
  const x=await (await post(origin,hash.slice(1))).json()
  assert.equal(x.total.total,70)
  assert.equal(a.run('summary',{project:'another'}).total.total,0)
  assert.equal(a.run('events',{project:'Demo'}).events.length,1)
  assert(!JSON.stringify(a.run('events')).includes('private-id'))
  const settings=a.run('settings').settings
  assert.throws(()=>a.run('save',{...settings,monthly:-1}))
  a.run('save',{...settings,overrides:[{model:row.model,input:1,cached:0,output:1,since:'2000-01-01'}]})
  assert.equal(a.run('summary').total.cost,65/1e6)
})
