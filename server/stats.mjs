import {readFileSync} from 'node:fs'
import {quote} from './prices.mjs'

const wasm = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('./rollup.wasm',import.meta.url)))).exports
const fields=['count','input','cached','output','reasoning','total','free','priced','cost','saved','unpriced','unpricedTokens']
const seriesSize=32

export function rollup(rows, turns, start, end, settings){
  const span=Math.max(1,end-start)
  const columns=span<=7*86400000?24:56
  const cells=7*columns
  const models=new Map(),projects=new Map()
  function add(index,key){if(!index.has(key))index.set(key,index.size)}
  for(const a of [rows,turns])for(const r of a){add(models,r.model);add(projects,r.project)}
  const timeline=1+models.size+projects.size
  const heats=timeline+seriesSize
  const projectsStart=heats+cells
  const groups=projectsStart+projects.size*seriesSize
  const base=wasm.init(groups)
  const staging=new Float64Array(wasm.memory.buffer,wasm.input(),2048*11)
  const stats=new Float64Array(wasm.memory.buffer,base,groups*fields.length)
  let count=0
  for(const r of rows){
    const {cost,saved,rate}=quote(r,settings.overrides)
    staging.set([(r.ts-start)/span,models.get(r.model),projects.get(r.project),r.input,r.cached,r.output,r.reasoning,r.total,cost??-1,saved??0,rate?.free?1:0],11*count++)
    if(count===2048){wasm.accumulate(count,models.size,projects.size,cells);count=0}
  }
  if(count)wasm.accumulate(count,models.size,projects.size,cells)
  function group(i){
    const x={}
    for(let k=0;k<fields.length;k++)x[fields[k]]=stats[i*fields.length+k]
    if(x.priced+x.free===0){x.cost=null;x.saved=null}
    return x
  }
  function buckets(from,len){
    return Array.from({length:len},(_,i)=>{
      const j=(from+i)*fields.length
      return [stats[j+5],stats[j],stats[j+6]+stats[j+7]===0?null:stats[j+8]]
    })
  }
  const byTurn=new Map()
  for(const r of rows){
    if(!r.turn||!r.session) continue
    const key=r.session+'-'+r.turn+'-'+r.model
    byTurn.set(key,(byTurn.get(key)??0)+r.output)
  }
  const health=()=>({timedTokens:0,timedMs:0,success:0,error:0,aborted:0,ms:0,ttft:0,samples:0})
  const overall=health()
  const byModel=[...models].map(([name,i])=>({name,...group(1+i),...health(),bins:Array.from({length:32},()=>[0,0,0,0])}))
  const bin=t=>Math.min(31,Math.max(0,Math.floor((t-start)*32/span)))
  for(const r of rows)byModel[models.get(r.model)].bins[bin(r.ts)][3]++
  for(const t of turns){
    const m=byModel[models.get(t.model)]
    const ix=['success','error','aborted'].indexOf(t.status)
    if(ix<0)continue
    m.bins[bin(t.ts)][ix]++
    for(const h of [overall,m]){
      h[t.status]++
      if(t.durationMs>0)h.ms+=t.durationMs
      if(t.durationMs>0&&t.status==='success'&&t.ts-t.durationMs>=start){
        const output=byTurn.get(t.session+'-'+t.turn+'-'+t.model)
        if(output>0){h.timedTokens+=output;h.timedMs+=t.durationMs}
      }
      if(t.ttftMs>0){h.ttft+=t.ttftMs;h.samples++}
    }
  }
  const desc=(a,b)=>b.total-a.total
  return {
    start,end,total:{...group(0),...overall},series:buckets(timeline,seriesSize),heat:buckets(heats,cells),
    models:byModel.sort(desc),
    projects:[...projects].map(([name,i])=>({name,...group(1+models.size+i),series:buckets(projectsStart+i*seriesSize,seriesSize)})).sort(desc)
  }
}

export function quotaHistory(rows, now){
  const windows=new Map()
  for(const row of rows){
    if(!row.minutes || !Number.isFinite(row.used) || !row.resets)continue
    const key=row.bucket+'-'+row.minutes
    // The same reset can drift by seconds when the client reconstructs it from a countdown.
    const tolerance=Math.min(5*60_000,row.minutes*600)
    if(!windows.has(key)||Math.abs(windows.get(key).anchor-row.resets)>tolerance)
      windows.set(key,{...row,anchor:row.resets,history:[]})
    const w=windows.get(key)
    if(w.used>row.used)w.history=[]
    if(row.used!==w.history.at(-1)?.[1])w.history.push([row.ts,row.used])
    w.ts=row.ts;w.used=row.used;w.resets=row.resets
  }
  const latest=Math.max(0,...rows.map(r=>r.ts))
  return [...windows.values()].filter(r=>r.ts>=latest-24*3600000 || r.resets>now).map(r=>{
    const expired=now>=r.resets,stale=now-r.ts>30*60*1000
    const [first,value]=r.history[0]
    const perHour=(r.used-value)*3600000/(r.ts-first)
    const eta=r.ts+3600000*(100-r.used)/perHour
    return {...r,expired,stale,forecast:!expired&&!stale&&r.history.length>=3&&r.ts-first>=3600000&&perHour>0&&Number.isFinite(eta)?eta:null}
  })
}
