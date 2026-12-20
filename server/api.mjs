import {DatabaseSync} from 'node:sqlite'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {syncIndex} from './ingest.mjs'
import {PRICES,quote} from './prices.mjs'
import {quotaHistory,rollup} from './stats.mjs'

const day=86400000
const defaults={monthly:null,overrides:[],auto:true,period:'all'}
const ranges=['today','yesterday','week','month','30','all']
function date(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('日期无效')
  const d=new Date(value+'T00:00:00')
  if(d.getDate()!==Number(value.slice(-2)))throw Error('日期无效')
  return +d
}
function next(d,n=1){const t=new Date(d);return t.setDate(t.getDate()+n)}
export function interval(now,oldest,p){
  const d=new Date(now)
  const today=d.setHours(0,0,0,0)
  let end=now+1
  let start
  switch(p.range){
    case 'today':start=today;break
    case 'yesterday':start=next(today,-1);end=today;break
    case 'week':start=next(today,-6);break
    case '30':start=next(today,-29);break
    case 'month':start=d.setDate(1);break
    case 'custom':start=date(p.from);end=Math.min(end,next(date(p.to)));break
    default:start=new Date(oldest??now).setHours(0,0,0,0)
  }
  if(start>=end)throw Error('请检查日期范围')
  return {start,end}
}
const validPrice=v=>Number.isFinite(v)&&v>=0&&v<=1e7
function validate(x){
  if(typeof x.auto!=='boolean'||!ranges.includes(x.period)||!Array.isArray(x.overrides)||x.overrides.length>256||
    !(x.monthly===null||validPrice(x.monthly)))throw Error('请检查设置')
  const keys=new Set()
  const overrides=x.overrides.map(({model,input,cached,output,since})=>{
    if(typeof model!=='string'||!/^[\w.:/-]{1,96}$/i.test(model)||![input,cached,output].every(validPrice)||cached>input)throw Error('请检查模型与单价')
    if(since!=='') date(since)
    model=model.toLowerCase()
    const id=model+'@'+since
    if(keys.has(id))throw Error('该模型已有同日价格')
    keys.add(id)
    return {model,input,cached,output,since}
  })
  return {auto:x.auto,period:x.period,monthly:x.monthly,overrides}
}
function filter(p,start,end){
  const args=[start,end]
  let sql=' WHERE ts>=? AND ts<?'
  for(const k of ['model','project'])if(typeof p[k]==='string'&&p[k]){
    sql+=' AND '+k+'=?';args.push(p[k])
  }
  return {sql,args}
}
let active
export function closeApi(){
  active?.close()
  active=undefined
}
export function createApi(home,dir){
  const id=createHash('sha256').update(resolve(home)).digest('hex').slice(0,12)
  mkdirSync(dir,{recursive:true})
  const db=new DatabaseSync(join(dir,'usage-v1-'+id+'.sqlite'))
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS prefs (id INTEGER PRIMARY KEY, data TEXT)')
  let scan=null,last=0
  function run(action,p={}){
    const now=Date.now()
    let settings={...defaults,...JSON.parse(db.prepare('SELECT data FROM prefs WHERE id=1').get()?.data??'{}')}
    if(action==='save'){
      settings=validate(p)
      db.prepare('INSERT OR REPLACE INTO prefs(id,data) VALUES(1,?)').run(JSON.stringify(settings))
      return {settings}
    }
    if(action==='settings')return {settings,rates:PRICES}
    if(!['refresh','summary','events'].includes(action))throw Error('无效操作')
    if(!scan||now-last>10000||action==='refresh'){
      scan=syncIndex(db,home);last=now
    }
    const oldest=db.prepare('SELECT min(ts) t FROM usage').get().t
    const {start,end}=interval(now,oldest,p)
    const {sql,args}=filter(p,start,end)
    if(action==='events'){
      const kind=p.errors?" AND status!='recorded'":" AND status='recorded'"
      const count=db.prepare('SELECT COUNT(*) n FROM usage'+sql+kind).get(...args).n
      const page=Math.max(0,Math.min(Math.ceil(count/50)-1,Number.isSafeInteger(p.page)?p.page:0))
      const events=db.prepare('SELECT ts,session,model,effort,project,input,cached,output,reasoning,total,status,detail,contextWindow,turn FROM usage'+sql+kind+' ORDER BY ts DESC, seq DESC LIMIT 50 OFFSET ?').all(...args,page*50)
      for(const row of events){
        const {cost,saved,rate}=quote(row,settings.overrides)
        row.cost=row.status==='recorded'?cost:null
        row.saved=saved;row.rate=rate?.source??''
      }
      return {count,page,events}
    }
    const rows=db.prepare("SELECT ts,model,project,session,turn,input,cached,output,total,reasoning FROM usage"+sql+" AND status='recorded' ORDER BY ts").all(...args)
    const turns=db.prepare('SELECT ts,model,project,session,turn,status,durationMs,ttftMs FROM turns'+sql).all(...args)
    const data=rollup(rows,turns,start,end,settings)
    const monthly=interval(now,null,{range:'month'}).start
    let monthlyCost=0,matched=0,missing=0
    for(const r of db.prepare("SELECT ts,model,input,cached,output FROM usage WHERE ts>=? AND ts<? AND status='recorded'").iterate(monthly,now+1)){
      const {cost,rate}=quote(r,settings.overrides)
      if(rate?.free)continue
      if(cost===null)missing++
      else{matched++;monthlyCost+=cost}
    }
    const quota=quotaHistory(db.prepare('SELECT ts,bucket,minutes,used,resets FROM quota WHERE ts>? ORDER BY ts').all(now-35*day),now)
    const options={}
    for(const k of ['model','project'])options[k]=db.prepare('SELECT DISTINCT '+k+' AS label FROM usage ORDER BY label').all().map(r=>r.label)
    return {...data,options,quota,scan,asOf:last,oldest,monthly:{cost:matched?monthlyCost:null,matched,missing}}
  }
  return {run,close:()=>db.close()}
}
export async function api(action,params={}){
  if(!active){
    const root=process.env.CODEX_HOME||join(homedir(),'.codex')
    const dir=process.env.POWERTOOLS_DATA_DIR||join(process.platform==='win32'?join(homedir(),'AppData','Local'):join(homedir(),'.local','share'),'CodexPowerTools')
    active=createApi(root,dir)
  }
  return active.run(action,params)
}
