import {useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {RefreshCw,ChevronDown,RotateCcw,ShieldCheck,Sun,Moon} from 'lucide-react'
import {type Data,type Filter,type Settings,type Prefs,type ThemeMode,embedded,subscribeHostTheme,call,date,stamp,ranges,label} from './client'
import {Overview} from './overview'
import {Events,SettingsPanel,PricePanel,Quotas} from './panels'
import './style.css'

const tabs=['概览','用量事件','错误事件','额度','价格','设置']
const init:Filter={range:'all',model:'',project:'',from:date(Date.now()-6*86400000),to:date(Date.now())}

function initialTheme():ThemeMode{
  if(document.documentElement.dataset.theme==='light')return 'light'
  try{
    const saved=localStorage.getItem('codex-powertools-theme')
    if(saved==='light'||saved==='dark')return saved
  }catch{}
  return 'dark'
}

function BrandIcon(){
  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5.04 17.88A8.5 8.5 0 1 1 18.96 17.88" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="12" cy="13.5" r="1.8" stroke="currentColor"/>
    <path d="M13.27 12.23L16.45 9.05" stroke="currentColor" strokeLinecap="round"/>
    <path d="M8.75 19.5H15.25" stroke="currentColor" strokeLinecap="round"/>
  </svg>
}

function App(){
  const [tab,setTab]=useState('概览')
  const [filter,setFilter]=useState(init)
  const [data,show]=useState<Data>()
  const [prefs,update]=useState<Prefs>()
  const [error,fail]=useState(''),[msg,tell]=useState('')
  const [busy,setBusy]=useState(false)
  const [theme,setTheme]=useState<ThemeMode>(initialTheme)
  const seq=useRef(0)
  useEffect(()=>{
    document.documentElement.dataset.theme=theme
    document.documentElement.style.colorScheme=theme
    if(!embedded){
      try{localStorage.setItem('codex-powertools-theme',theme)}catch{}
    }
  },[theme])
  useEffect(()=>subscribeHostTheme(t=>setTheme(t)),[])
  const load=useCallback(async (p:Filter,refresh=false,quiet=false)=>{
    const i=++seq.current
    if(!quiet)setBusy(true)
    try{
      if(p.range==='custom'&&(!p.from||!p.to||p.from>p.to))throw Error('开始日期不能晚于结束日期')
      const d=await call<Data>(refresh?'refresh':'summary',p)
      if(i===seq.current){show(d);fail('')}
    }catch(e){if(i===seq.current)fail((e as Error).message)}
    finally{if(i===seq.current)setBusy(false)}
  },[])
  function start(){
    fail('')
    call<Prefs>('settings').then(p=>{
      update(p);setFilter({...init,range:p.settings.period})
    }).catch(e=>fail(e.message))
  }
  useEffect(start,[])
  useEffect(()=>{
    if(!prefs)return
    load(filter)
    if(prefs.settings.auto){
      const sync=()=>{if(!document.hidden)load(filter,false,true)}
      const interval=setInterval(sync,15000)
      document.addEventListener('visibilitychange',sync)
      return ()=>{clearInterval(interval);document.removeEventListener('visibilitychange',sync)}
    }
  },[filter,prefs,load])
  function go(next:string){setTab(next);window.scrollTo({top:0})}
  function change(x:Partial<Filter>){setFilter({...filter,...x});window.scrollTo({top:0})}
  async function save(s:Settings){
    if(!prefs)return false
    try{
      const {settings}=await call<{settings:Settings}>('save',s)
      update({...prefs,settings});tell('已保存到本机')
      setTimeout(()=>tell(''),2300)
      return true
    }catch(e){fail((e as Error).message);return false}
  }
  const cuts=!!filter.project||!!filter.model
  return <main>
    <div className="sticky">
      <div className="top">
        <button className="brand" onClick={()=>go('概览')}>
          <span className="brandMark"><BrandIcon/></span>
          <span className="brandName">Codex PowerTools</span>
        </button>
        <nav aria-label="主导航">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>go(t)}>{t}</button>)}</nav>
        <div className="topActions">
          {!embedded&&<button className="icon" title={theme==='dark'?'切换到浅色模式':'切换到深色模式'} aria-label="切换主题" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')}>{theme==='dark'?<Sun/>:<Moon/>}</button>}
          <button className="icon" title="立即刷新" aria-label="立即刷新" disabled={busy} onClick={()=>prefs?load(filter,true):start()}><RefreshCw className={busy?'spin':''}/></button>
        </div>
      </div>
      {tabs.indexOf(tab)<3&&data&&<div className="filter">
        <label className="select"><select aria-label="时间范围" value={filter.range} onChange={e=>change({range:e.target.value})}>
          {Object.entries(ranges).map(([v,s])=><option key={v} value={v}>{s}</option>)}</select><ChevronDown/></label>
        {filter.range==='custom'?<div className="dates"><input type="date" aria-label="开始日期" value={filter.from} max={date(Date.now())} onChange={e=>change({from:e.target.value})}/><span>至</span><input type="date" value={filter.to} aria-label="结束日期" max={date(Date.now())} onChange={e=>change({to:e.target.value})}/></div>:
          <span className="dim range">{date(data.start)}{date(data.start)!==date(data.end-1)?' — '+date(data.end-1):''}</span>}
        <span className="grow"/>
        {(['model','project'] as const).map(key=><label key={key} className="select minor"><select aria-label={key==='model'?'模型':'项目'} value={filter[key]} onChange={e=>change({[key]:e.target.value})}>
          <option value="">{key==='model'?'全部模型':'全部项目'}</option>
          {data.options[key].map(k=><option key={k} value={k}>{label(k)}</option>)}</select><ChevronDown/></label>)}
        {cuts&&<button className="icon" aria-label="清除筛选" title="清除筛选" onClick={()=>change({project:'',model:''})}><RotateCcw/></button>}
      </div>}
    </div>
    {msg&&<div role="status" className="toast">{msg}</div>}
    {error&&<div className="alert" role="alert">{error} <button className="link" onClick={()=>prefs?load(filter,true):start()}>重试</button></div>}
    {data&&prefs?<div className="content">
      {(data.scan.errors>0||data.scan.malformed>0)&&<div className="alert">部分文件未完整读取，可在设置查看详情。</div>}
      {tab==='概览'&&<Overview d={data} filter={filter} change={change} go={go}/>}
      {(tab==='用量事件'||tab==='错误事件')&&<Events key={tab+JSON.stringify(filter)} filter={filter} errors={tab==='错误事件'} version={data.asOf}/>}
      {tab==='额度'&&<Quotas d={data} settings={prefs.settings} go={go}/>}
      {tab==='价格'&&<PricePanel d={data} prefs={prefs} save={save}/>}
      {tab==='设置'&&<SettingsPanel d={data} prefs={prefs} save={save}/>}
      <footer><ShieldCheck/>仅本机统计 <span>·</span> {stamp(data.asOf).slice(11)} 更新 <span>·</span> 参考费用按标准速度估算，实际扣款以账单为准</footer>
    </div>:!error&&<div className="empty loading"><RefreshCw className="spin"/>正在建立本机用量索引…</div>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
