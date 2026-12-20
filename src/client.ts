export type Metric=0|1|2
export type Bucket=[number,number,number|null]
export type Rate={model:string,input:number,cached:number,output:number,since:string,source?:string,url?:string,free?:boolean}
export type Settings={monthly:number|null,period:string,auto:boolean,overrides:Rate[]}
export type Prefs={rates:Rate[],settings:Settings}
export type Filter={range:string,from:string,to:string,project:string,model:string}
export type Usage={input:number,cached:number,output:number,total:number,reasoning:number,count:number,cost:number|null,saved:number|null,free:number,priced:number,unpriced:number,unpricedTokens:number}
export type Health={timedMs:number,timedTokens:number,success:number,error:number,aborted:number,ms:number,ttft:number,samples:number}
export type Model=Usage&Health&{name:string,bins:[number,number,number,number][]}
export type Project=Usage&{name:string,series:Bucket[]}
export type Quota={ts:number,bucket:string,minutes:number,used:number,resets:number,expired:boolean,stale:boolean,history:[number,number][],forecast:number|null}
export type Data={start:number,end:number,oldest:number|null,total:Usage&Health,models:Model[],projects:Project[],series:Bucket[],heat:Bucket[],quota:Quota[],asOf:number,options:{model:string[],project:string[]},scan:{files:number,errors:number,malformed:number,elapsedMs:number},monthly:{cost:number|null,matched:number,missing:number}}
export type Row={ts:number,session:string,project:string,model:string,effort:string,input:number,cached:number,output:number,reasoning:number,total:number,status:string,detail:string,contextWindow:number|null,cost:number|null,saved:number|null,rate:string}
export type List={events:Row[],page:number,count:number}

export type ThemeMode='dark'|'light'
type HostContext={theme?:string,styles?:{variables?:Record<string,string>}}

let id=0
const pending=new Map<number,{ok:(res:any)=>void,fail:(err:Error)=>void}>()
export const embedded=window.parent!==window
let init:Promise<void>|undefined
let hostTheme:ThemeMode|null=null
const themeListeners=new Set<(t:ThemeMode)=>void>()

const allowedHostVars=new Set([
  '--color-background-primary','--color-background-secondary','--color-background-tertiary','--color-background-inverse',
  '--color-background-info','--color-background-danger','--color-background-success','--color-background-warning',
  '--color-text-primary','--color-text-secondary','--color-text-tertiary','--color-text-inverse',
  '--color-text-info','--color-text-danger','--color-text-success','--color-text-warning',
  '--color-border-primary','--color-border-secondary','--color-border-tertiary','--color-ring-primary',
  '--font-sans','--font-mono'
])

function applyHostContext(ctx?:HostContext){
  if(!ctx||typeof ctx!=='object')return
  const root=document.documentElement
  if(ctx.theme==='light'||ctx.theme==='dark'){
    hostTheme=ctx.theme
    root.dataset.theme=ctx.theme
    root.style.colorScheme=ctx.theme
    for(const fn of themeListeners)fn(ctx.theme)
  }
  const vars=ctx.styles?.variables
  if(vars&&typeof vars==='object'){
    let applied=false
    for(const [k,v] of Object.entries(vars)){
      if(allowedHostVars.has(k)&&typeof v==='string'&&v.trim()){
        root.style.setProperty(k,v.trim())
        applied=true
      }
    }
    if(applied)root.dataset.hostStyled='1'
  }
}

export function subscribeHostTheme(fn:(t:ThemeMode)=>void){
  themeListeners.add(fn)
  if(hostTheme)fn(hostTheme)
  return ()=>{themeListeners.delete(fn)}
}

function rpc(method:string,params:object){
  const n=++id
  return new Promise<any>((resolve,reject)=>{
    const timer=window.setTimeout(()=>{pending.delete(n);reject(Error('宿主没有响应，请重开插件或使用本地预览。'))},30000)
    pending.set(n,{ok:r=>{clearTimeout(timer);resolve(r)},fail:e=>{clearTimeout(timer);reject(e)}})
    window.parent.postMessage({jsonrpc:'2.0',id:n,method,params},'*')
  })
}
window.addEventListener('message',e=>{
  if(!embedded||e.source!==window.parent||e.data?.jsonrpc!=='2.0')return
  if(e.data.id===undefined&&e.data.method==='ui/notifications/host-context-changed'){
    applyHostContext(e.data.params)
    return
  }
  const p=pending.get(e.data.id)
  if(!p)return
  pending.delete(e.data.id)
  if(e.data.error)p.fail(Error(e.data.error.message))
  else p.ok(e.data.result)
})
async function connect(){
  const res=await rpc('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'codex-powertools',version:'0.1.2'},appCapabilities:{availableDisplayModes:['fullscreen']}})
  applyHostContext(res?.hostContext)
  window.parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized',params:{}},'*')
}
export async function call<T>(action:string,params:object={}):Promise<T>{
  if(embedded){
    await (init??=connect().catch(e=>{init=undefined;throw e}))
    const r=await rpc('tools/call',{name:action==='save'?'powertools_save':'powertools_data',arguments:{action,params}})
    if(r.isError||!r.structuredContent)throw Error(r.content?.[0]?.text||'插件未返回数据')
    return r.structuredContent
  }
  if(location.protocol==='file:') throw Error('请从项目目录运行「launch.cmd」，或在 Codex 中启动插件。')
  const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-PowerTools':location.hash.slice(1)},body:JSON.stringify({action,params})})
  if(!r.ok)throw Error(r.status===403?'请从本地启动器重新打开面板。':'操作失败，请检查日期范围和设置。')
  return r.json()
}
export const fmt=(x:number)=>x.toLocaleString('en-US')
export const short=(x:number)=>{for(const [n,t] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']] as const)if(x>=n)return +(x/n).toFixed(2)+t;return String(x)}
export const usd=(n:number|null,prec=2)=>n==null?'—':n>0&&n<10**-prec?'<$'+(10**-prec).toFixed(prec):'$'+n.toLocaleString('en-US',{minimumFractionDigits:prec,maximumFractionDigits:prec})
export const pct=(x:number,y:number)=>y?+(x/y*100).toFixed(1)+'%':'—'
export const pad=(n:number)=>String(n).padStart(2,'0')
export function date(t:number){const d=new Date(t);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
export const stamp=(t:number)=>date(t)+' '+new Date(t).toTimeString().slice(0,5)
export function duration(ms:number){
  if(!Number.isFinite(ms)||ms<=0)return '—'
  if(ms<60000)return (ms/1000).toFixed(1)+' 秒'
  const mins=Math.ceil(ms/60000),h=Math.floor(mins/60)
  return (h>=24?Math.floor(h/24)+' 天 ':'')+(h?h%24+' 小时 ':'')+(mins%60)+' 分'
}
export const ranges:Record<string,string>={all:'全部时间',today:'今天',yesterday:'昨天',week:'近 7 天','30':'近 30 天',month:'本月',custom:'自定义日期'}
export const label=(s:string)=>s==='unknown'?'未识别模型':/^[A-Za-z]:$/.test(s)?s+'（根目录）':s
export const tooltip=(s:string)=>({'aborted':'已中止','context_window_exceeded':'上下文超限','usage_limit_exceeded':'用量超限','server_overloaded':'服务繁忙','unauthorized':'登录验证失败','bad_request':'请求参数异常','response_stream_disconnected':'响应连接中断','response_too_many_failed_attempts':'多次重试失败'} as Record<string,string>)[s]||'轮次错误'
