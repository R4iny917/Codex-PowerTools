import {useState,useEffect} from 'react'
import {ChevronLeft,ChevronRight,ChevronDown,Info,Plus,Save,Clock3,Check,X,ArrowUpRight} from 'lucide-react'
import {call,type List,type Prefs,type Settings,type Row,type Rate,type Filter,type Data,fmt,usd,stamp,date,duration,pct,label,tooltip} from './client'
import {Spark} from './overview'

export function Events({filter,errors,version}:{filter:Filter,errors:boolean,version:number}){
  const [page,setPage]=useState(0),[list,show]=useState<List|null>(null),[failure,fail]=useState(''),[detail,select]=useState<Row|null>(null)
  useEffect(()=>{
    let live=true
    call<List>('events',{...filter,errors,page}).then(r=>{if(live){show(r);fail('')}}).catch(e=>{if(live)fail(e.message)})
    return ()=>{live=false}
  },[filter,errors,page,version])
  if(failure)return <section className="card empty">{failure}</section>
  if(!list)return <section className="card empty">正在读取本机索引…</section>
  const last=Math.max(1,Math.ceil(list.count/50))
  return <section className="card">
    <header><h2>{errors?'错误与中止':'用量事件'}</h2><span className="dim">{fmt(list.count)} 条</span>
      <div className="pager"><button aria-label="上一页" disabled={list.page<1} onClick={()=>setPage(list.page-1)}><ChevronLeft/></button>{list.page+1} / {last}<button aria-label="下一页" disabled={list.page+1>=last} onClick={()=>setPage(list.page+1)}><ChevronRight/></button></div></header>
    <p>{errors?'按轮次结束事件统计。主动中止单独标记，不计为服务失败。':'每行对应一条去重后的用量记录。点击时间查看精确计量与价格来源。'}</p>
    {list.count===0?<div className="empty">{errors?'所选范围内没有错误或中止记录':'所选范围没有用量记录'}</div>:<div className="scroll"><table><thead><tr>{['本地时间','项目','模型','推理强度',...errors?['结束原因']:['输入','缓存','输出','参考费用']].map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{list.events.map((e,i)=><tr key={i}><td><button className="link mono" onClick={()=>select(e)}>{stamp(e.ts).slice(5)}{new Date(e.ts).toTimeString().slice(5,8)}</button></td><td className="cellclip" title={e.project}>{label(e.project)}</td><td className="mono">{label(e.model)}</td><td>{e.effort||'—'}</td>
      {errors?<td className={e.status==='aborted'?'warning':'negative'}>{tooltip(e.detail)}</td>:<><td>{fmt(e.input)}</td><td>{fmt(e.cached)}</td><td>{fmt(e.output)}</td><td>{usd(e.cost,4)}</td></>}</tr>)}</tbody></table></div>}
    {detail&&<dialog ref={el=>{if(el&&!el.open)el.showModal()}} onClose={()=>select(null)}><header><h2>记录详情</h2><button className="icon" aria-label="关闭" onClick={()=>select(null)}><X/></button></header>
      <dl>{[['时间',stamp(detail.ts)],['项目',detail.project],['会话标识',detail.session.slice(0,10)],['模型',label(detail.model)],...errors?[['状态',tooltip(detail.detail)]]:[
      ['非缓存输入',fmt(detail.input-detail.cached)],['缓存输入',fmt(detail.cached)],['总输出',fmt(detail.output)],['其中推理',fmt(detail.reasoning)],['本条 Token',fmt(detail.total)],['记录的上下文窗口',detail.contextWindow?fmt(detail.contextWindow):'—'],['上下文占用估算',detail.contextWindow?pct(detail.total,detail.contextWindow):'—'],['定价方式',detail.rate||'未定价'],['缓存节省估算',usd(detail.saved,5)],['参考费用',usd(detail.cost,5)]]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></dialog>}
  </section>
}
export function Quotas({d,settings,go}:{d:Data,settings:Settings,go:(s:string)=>void}){
  const now=Date.now()
  const fee=settings.monthly
  return <>
    {d.quota.length===0&&<section className="card empty">最近没有可读取的额度快照。完成一次 Codex 对话后再刷新。</section>}
    {d.quota.map(q=>{
      const left=Math.max(0,100-q.used)
      return <section className="card quota" key={q.bucket+q.minutes}>
        <header><h2>{q.minutes%1440===0?q.minutes/1440+' 天':q.minutes%60===0?q.minutes/60+' 小时':q.minutes+' 分钟'}额度</h2>
        <span className="end fine"><Clock3 size={14}/>{q.expired?'周期已结束':q.stale?'上次记录':'快照'} · {stamp(q.ts)}</span></header>
        <strong>{q.expired?'等待新快照':+left.toFixed(1)+'% 剩余'}</strong>
        <div className="gauge"><span style={{width:(q.expired?0:left)+'%'}}/></div>
        <div className="axis"><span>{stamp(q.resets)} 重置</span><span>{q.expired?'旧数据已失效':'还剩 '+duration(q.resets-now)}</span></div>
        {q.history.length>1&&<><h3>本周期已用比例 · 按记录顺序</h3><Spark points={q.history.map(a=>a[1])}/></>}
        <p>{q.expired?'本周期尚无记录，请在下次运行 Codex 后刷新。':q.stale?'快照超过 30 分钟未更新，仅供回顾，不推算剩余时间。':q.forecast?q.forecast<q.resets?'按本周期平均消耗速度，预计 '+stamp(q.forecast)+' 用完。':'按本周期平均消耗速度，预计可用到下次重置。':'需要至少 3 次额度变化且跨度达到 1 小时，才会预测剩余时间。'}</p>
      </section>
    })}
    <section className="card"><header><h2>订阅价值参考</h2><button className="link end" onClick={()=>go('设置')}>设置月费 <ArrowUpRight size={15}/></button></header>
      <div className="values"><div>本月参考费用<b>{usd(d.monthly.cost)}</b></div><div>每月订阅费<b>{fee?usd(fee):'未填写'}</b></div><div>等效价值倍数<b>{fee&&d.monthly.cost!==null?(d.monthly.cost/fee).toFixed(2)+' ×':'—'}</b></div></div>
      <p>使用本机本自然月的已定价用量与月费对比，仅用于了解使用规模。未定价 {d.monthly.missing} 条，订阅范围及真实扣款以官方账单为准。</p>
    </section><section className="card savings"><Info size={16}/>额度取自本机记录。这里只展示有快照的窗口，不用 Token 数量反推套餐额度。</section>
  </>
}
type Forms={prefs:Prefs,save:(s:Settings)=>Promise<boolean>}
export function PricePanel({prefs,save,d}:Forms&{d:Data}){
  const [editing,edit]=useState<Rate|null>(null),[msg,setMsg]=useState('')
  const {overrides}=prefs.settings
  const known=[...overrides,...prefs.rates]
  const models=d.options.model.filter(s=>s!=='unknown')
  const ordered=[...known].sort((a,b)=>Number(models.includes(b.model))-Number(models.includes(a.model))||b.since.localeCompare(a.since))
  function start(r?:Rate){
    edit({model:r?.model||'',input:r?.input??0,cached:r?.cached??0,output:r?.output??0,since:r?.source?date(Date.now()):r?.since??date(Date.now())})
    setMsg('')
  }
  return <>
    <section className="card">
      <header><h2>模型价格</h2><span className="fine dim">USD / 百万 Token</span><button className="button end" onClick={()=>start()}><Plus/>添加价格</button></header>
      <p>默认按 Codex 标准速度美元价估算，缺少 Codex 价格的已知模型采用对应 API 参考价。缓存输入单独计价，推理已含在输出中。未定价显示为「—」。</p>
      <p>内置参考价核对于 2026-12-20。自定义价格从所选日期的本地零点起生效，保留之前的定价。速度倍率、订阅优惠及额外工具费用未计入。</p>
      {editing&&<form className="editor" onSubmit={async e=>{
        e.preventDefault()
        if(!editing.model.trim()||editing.cached>editing.input){setMsg('请填写模型名，缓存价不能高于输入价。');return}
        const item={...editing,model:editing.model.trim().toLowerCase()}
        if(await save({...prefs.settings,overrides:[item,...overrides.filter(x=>x.model!==item.model||x.since!==item.since)]}))edit(null)
      }}>
        <label>模型 ID<input required pattern="[\w.:/\-]+" maxLength={96} list="locals" placeholder="例如 gpt-6.3-astra" value={editing.model} onChange={e=>edit({...editing,model:e.target.value})}/></label>
        <datalist id="locals">{models.map(k=><option key={k}>{k}</option>)}</datalist>
        {(['input','cached','output'] as const).map((k,i)=><label key={k}>{['输入','缓存输入','输出'][i]}<input required type="number" step="any" min="0" max="10000000" value={Number.isNaN(editing[k])?'':editing[k]} onChange={e=>edit({...editing,[k]:e.target.valueAsNumber})}/></label>)}
        <label>生效日期<input required type="date" value={editing.since} onChange={e=>edit({...editing,since:e.target.value})}/></label>
        <button className="button accent"><Save/>保存</button><button type="button" className="button" onClick={()=>edit(null)}>取消</button>
        {msg&&<div className="negative">{msg}</div>}
      </form>}
      <div className="scroll"><table><thead><tr>{['模型','输入','缓存输入','输出','生效日期','依据',''].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>
        {ordered.map(r=><tr key={r.model+r.since}>
          <td className="mono">{models.includes(r.model)&&<i className="blue"/>} {r.model}</td><td>{r.input}</td><td>{r.cached}</td><td>{r.output}</td><td>{r.since||'基础价'}</td>
          <td>{r.url?<a href={r.url} target="_blank" rel="noopener noreferrer">{r.source} ↗</a>:'自定义'}</td>
          <td><button className="link" onClick={()=>{start(r);window.scrollTo({top:0})}}>{r.source?'调整':'编辑'}</button>
            {!r.source&&<button className="link reset" onClick={()=>save({...prefs.settings,overrides:overrides.filter(x=>x!==r)})}>撤销</button>}</td>
        </tr>)}
      </tbody></table></div>
    </section>
  </>
}
export function SettingsPanel({prefs,save,d}:Forms&{d:Data}){
  const [s,update]=useState(prefs.settings)
  return <><section className="card"><header><h2>显示与统计</h2></header>
    <form className="preferences" onSubmit={e=>{e.preventDefault();save(s)}}>
      <label><span>每月订阅费<small>仅用于计算本月等效价值，单位为美元</small></span>
        <input placeholder="选填" type="number" min="0" max="10000000" step="0.01" value={s.monthly??''} onChange={e=>update({...s,monthly:e.target.value===''?null:e.target.valueAsNumber})}/></label>
      <label><span>默认时间范围<small>下次打开插件时使用</small></span>
        <span className="select"><select value={s.period} onChange={e=>update({...s,period:e.target.value})}>{Object.entries({all:'全部时间',today:'今天',yesterday:'昨天',week:'近 7 天','30':'近 30 天',month:'本月'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><ChevronDown/></span></label>
      <label><span>自动刷新<small>面板可见时，每 15 秒检查新增记录</small></span><input type="checkbox" checked={s.auto} onChange={e=>update({...s,auto:e.target.checked})}/></label>
      <button className="button accent"><Check/>保存设置</button>
    </form></section>
    <section className="card"><header><h2>本机数据</h2><span className="end fine">Codex PowerTools 0.1.2</span></header>
      <dl>{[['会话及归档文件',fmt(d.scan.files)],['最早用量',d.oldest?stamp(d.oldest):'暂无'],['上次扫描',stamp(d.asOf)],['扫描耗时',d.scan.elapsedMs+' ms'],['读取异常 / 无效行',d.scan.errors+' / '+d.scan.malformed]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>仅扫描本机 Codex 的会话与归档。索引保存在本地，保留计量数据、模型、目录名和匿名会话标识，不保存对话正文和密钥。项目按工作目录末级名称归类。同名目录可能合并，从盘符启动的会话显示为根目录。</p>
      <p>用量记录与任务轮次分开统计。一轮可能产生多条记录，重试失败未必写入日志。成功率仅使用明确完成及错误的轮次，不包含中止。</p>
    </section></>
}
