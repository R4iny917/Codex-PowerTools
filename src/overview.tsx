import {useId,useState,type ReactNode} from 'react'
import {ArrowLeftRight,Layers3,ReceiptText,ArrowUpRight,ChevronDown,Info} from 'lucide-react'
import {type Data,type Metric,type Usage,type Filter,short,pct,usd,fmt,date,stamp,duration,label} from './client'

const accent='var(--accent)'
const colors=[
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)',
  'var(--chart-8)'
]
const muted='var(--chart-muted)'
const names=['Token','记录','费用']
const val=(u:Usage,m:Metric)=>m===0?u.total:m===1?u.count:u.cost
const metricText=(x:number|null,m:Metric)=>m===2?usd(x):x===null?'—':short(x)
const exact=(x:number|null,m:Metric)=>m===2?usd(x,4):x===null?'未记录':fmt(x)+(m===0?' Token':' 条记录')

export function Toggle({v,set}:{v:Metric,set:(m:Metric)=>void}){
  return <div className="toggles">{names.map((s,i)=><button key={s} aria-pressed={v===i} onClick={()=>set(i as Metric)}>{s}</button>)}</div>
}
export function Spark({points,color=accent}:{points:number[],color?:string}){
  const gid='sp-'+useId().replace(/[^a-zA-Z0-9]/g,'')
  const top=Math.max(0.00001,...points)
  const coords=points.map((n,i)=> (i/Math.max(1,points.length-1)*320).toFixed(2)+','+(42-37*n/top).toFixed(2))
  return <svg viewBox="0 0 320 46" preserveAspectRatio="none" className="spark" aria-hidden="true">
    <defs>
      <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity=".18"/>
        <stop offset="100%" stopColor={color} stopOpacity="0"/>
      </linearGradient>
    </defs>
    <polygon points={['0,46',...coords,'320,46'].join(' ')} fill={`url(#${gid})`}/>
    <polyline points={coords.join(' ')} fill="none" stroke={color} strokeWidth="1.65" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>
}
function Card({name,value,icon,children,m,d,go,hint}:{name:string,value:string,icon:ReactNode,children:ReactNode,m:Metric,d:Data,go:()=>void,hint:string}){
  return <button className="card stat" onClick={go} title={hint}>
    <span className="statTitle"><span>{name}</span><span className="statIcon">{icon}</span></span>
    <strong>{value}</strong><span className="details">{children}</span>
    <Spark points={d.series.map(b=>b[m]??0)}/>
  </button>
}
function binLabel(d:Data,i:number,len:number){
  const step=(d.end-d.start)/len
  const a=d.start+i*step,b=a+step-1
  return stamp(a).slice(5)+' – '+stamp(b).slice(date(a)===date(b)?11:5)
}
function heatTint(ratio:number){
  const pct=Math.round(24+74*Math.pow(ratio,.46))
  return `color-mix(in srgb, var(--heat-color) ${pct}%, var(--cell-empty))`
}
function Heat({d}:{d:Data}){
  const [metric,set]=useState<Metric>(0)
  const [pos,hover]=useState(-1)
  const max=Math.max(...d.heat.map(x=>x[metric]??0),0.00001)
  const n=d.heat.length
  const span=d.end-d.start
  return <section className="card heat"><header><h2>用量热力图</h2>
    <span className="hovertext">{pos>=0&&d.heat[pos]?binLabel(d,pos,n)+' · '+exact(d.heat[pos][metric],metric):''}</span>
    <Toggle v={metric} set={set}/></header>
    <div className="gridHeat" style={{gridTemplateColumns:'repeat('+n/7+',1fr)'}} onMouseLeave={()=>hover(-1)}>
      {d.heat.map((a,i)=>{
        const value=a[metric]??0
        return <span key={i} onMouseEnter={()=>hover(i)} onClick={()=>hover(i)}
          style={{backgroundColor:value>0?heatTint(value/max):undefined}}
          title={binLabel(d,i,n)+'  '+exact(a[metric],metric)}/>
      })}
    </div><div className="axis">{[0,1,2,3,4].map(i=>{
      const time=d.start+(span-1)*i/4
      return <span key={i}>{span<=86400000?stamp(time).slice(11):span<4*86400000?stamp(time).slice(5):date(time).slice(5).replace('-','/')}</span>
    })}</div>
  </section>
}
function Health({d,choose}:{d:Data,choose:(model:string)=>void}){
  const h=d.total
  const models=d.models.filter(m=>m.count+m.success+m.error+m.aborted>0)
  return <section className="card"><header><h2>模型健康时间线</h2>
    <span className="legend"><i className="green"/>完成<i className="red"/>错误<i className="gold"/>中止<i className="blue"/>仅计量</span>
    <span className="end">{pct(h.success,h.success+h.error)} 成功</span></header>
    {models.map(m=><button className="healthRow" key={m.name} onClick={()=>choose(m.name)}>
      <span className="clip mono">{label(m.name)}</span>
      <span className="bins">{m.bins.map(([a,b,c,q],i)=><i className={b?'bad':c?'stop':a?'good':q?'record':''} key={i}
        title={binLabel(d,i,32)+'\n'+a+' 完成 · '+b+' 错误 · '+c+' 中止 · '+q+' 条计量'}/>)}</span>
      <span className="rate" title="成功率按完成轮次除以完成与报错轮次之和计算，不包含中止和未结束的轮次">{pct(m.success,m.success+m.error)}</span>
    </button>)}
  </section>
}
type Slice={name:string,value:number|null,color:string,other?:boolean}
function Ring({slices,m,choose}:{slices:Slice[],m:Metric,choose:(s:string)=>void}){
  const [idx,hover]=useState(-1)
  const sum=slices.reduce((acc,a)=>acc+(a.value??0),0)
  let offset=0
  const cur=slices[idx]
  return <div className="ring" onMouseLeave={()=>hover(-1)}>
    <svg viewBox="0 0 120 120" aria-label={names[m]+'分布'}>
      <circle cx="60" cy="60" r="53" stroke="var(--ring-track)" fill="none" strokeWidth="7"/>
      {slices.map((s,i)=>{
        const ratio=sum?(s.value??0)/sum*100:0,start=offset
        offset+=ratio
        if(!ratio)return null
        const arc=ratio>=99.999?100:Math.max(ratio*.82,ratio-.45)
        return <circle key={i} className="segment" cx="60" cy="60" r="53" fill="none" stroke={s.color} pathLength="100"
          strokeWidth={idx===i?9:7} strokeDasharray={arc+' '+(100-arc)} strokeDashoffset={-start} transform="rotate(-90 60 60)"
          opacity={idx===-1||idx===i?1:.38} onMouseEnter={()=>hover(i)} onClick={()=>choose(s.name)}><title>{label(s.name)+' · '+exact(s.value,m)}</title></circle>
      })}
    </svg>
    <div>{cur?metricText(cur.value,m):metricText(slices.some(s=>s.value!==null)?sum:null,m)}<small>{cur?label(cur.name):['Token','计量记录','参考费用 (USD)'][m]}</small></div>
  </div>
}
function distribution(items:(Usage&{name:string})[],m:Metric,palette:(s:string)=>string):Slice[]{
  const sorted=items.filter(u=>u.count>0)
  const list:Slice[]=sorted.slice(0,5).map(u=>({name:u.name,value:val(u,m),color:palette(u.name)}))
  if(sorted.length>5){
    const xs=sorted.slice(5).map(u=>val(u,m)).filter((x):x is number=>x!==null)
    list.push({name:'其他',value:xs.length?xs.reduce((a,b)=>a+b,0):null,color:muted,other:true})
  }
  return list
}
function Donut({d,m,choose}:{d:Data,m:Metric,choose:(s:string)=>void}){
  const list=distribution(d.models,m,s=>modelColor(s,d))
  const sum=val(d.total,m)??0
  return <section className="card donut"><header><h2>{m===0?'Token 分布':'费用分布'}</h2>
    {m===2&&<span className="end fine">仅计入已定价用量</span>}</header>
    <div className="wheel"><Ring slices={list} m={m} choose={choose}/>
      <div className="slices">{list.map(s=><button key={s.name} onClick={()=>choose(s.name)} title={s.name+' · '+exact(s.value,m)}>
        <i style={{background:s.color}}/><span className="clip mono">{label(s.name)}</span>
        <span className="num">{metricText(s.value,m)}</span><span className="dim">{s.value==null?'—':pct(s.value,sum)}</span>
      </button>)}</div></div></section>
}
function modelColor(s:string,d:Data){
  if(s==='codex-auto-review')return colors[2]
  const palette=colors.filter((_,i)=>i!==2)
  return palette[d.options.model.filter(x=>x!=='codex-auto-review').indexOf(s)%palette.length]||muted
}
function Projects({d,choose}:{d:Data,choose:(s:string)=>void}){
  const [m,set]=useState<Metric>(0)
  const [more,expand]=useState(false)
  const ranked=d.projects.filter(p=>p.count>0).sort((a,b)=>(val(b,m)??-1)-(val(a,m)??-1))
  const palette=(name:string)=>colors[d.options.project.indexOf(name)%colors.length]||muted
  const list=distribution(ranked,m,palette)
  const sum=val(d.total,m)??0
  return <section className="card projects"><header><h2>项目用量统计</h2><Toggle v={m} set={set}/></header>
    <div className="projectBody"><Ring slices={list} m={m} choose={s=>s==='其他'?expand(true):choose(s)}/><div>
    {ranked.slice(0,more?undefined:5).map(p=>{
      const n=val(p,m),max=Math.max(.000001,...p.series.map(s=>s[m]??0))
      return <button key={p.name} className="project" onClick={()=>choose(p.name)}>
        <span><i style={{background:palette(p.name)}}/><b className="clip">{label(p.name)}</b><span className="dim">{n===null?'—':pct(n,sum)}</span>
          <b className="num">{metricText(n,m)}</b><span className="dim">{m===1?short(p.total)+' Token':short(p.count)+' 条'}</span><ArrowUpRight size={14}/></span>
        <span className="bins">{p.series.map((b,i)=><i key={i} style={{background:b[m]?`color-mix(in srgb, var(--heat-color) ${Math.round(24+74*(b[m]??0)/max)}%, var(--cell-empty))`:undefined}}
          title={binLabel(d,i,32)+' · '+exact(b[m],m)}/>)}</span>
      </button>
    })}
    {ranked.length>5&&<button className="more" onClick={()=>expand(!more)}>{more?'收起':'全部 '+ranked.length+' 个项目'}<ChevronDown size={14}/></button>}</div></div>
  </section>
}
export function Overview({d,filter,change,go}:{d:Data,filter:Filter,change:(x:Partial<Filter>)=>void,go:(s:string)=>void}){
  const t=d.total
  const choose=(model:string)=>model==='其他'?document.querySelector('#models')?.scrollIntoView({behavior:'smooth'}):change({model:filter.model===model?'':model})
  return <>
    <div className="trio">
      <Card d={d} m={1} name="用量记录" value={short(t.count)} go={()=>go('用量事件')} icon={<ArrowLeftRight/>} hint={'共 '+fmt(t.count)+' 条去重计量记录。每轮任务可有多条记录，以下为轮次状态。'}>
        <span className="dots"><i className="green"/>{fmt(t.success)} 完成<i className="red"/>{t.error} 错误<i className="gold"/>{t.aborted} 中止</span>
        <span>任务轮次 {fmt(t.success+t.error+t.aborted)} · 已结束</span>
      </Card>
      <Card d={d} m={0} name="累计 Token" value={short(t.total)} go={()=>go('用量事件')} icon={<Layers3/>} hint={'共 '+fmt(t.total)+' Token，含 '+fmt(t.reasoning)+' 推理 Token（已计入输出）'}>
        <span>{short(t.input)} 输入 / {short(t.output)} 输出</span>
        <span>缓存命中 <b className="positive">{pct(t.cached,t.input)}</b>（{short(t.cached)}）</span>
      </Card>
      <Card d={d} m={2} name="参考费用" value={usd(t.cost)} go={()=>go('价格')} icon={<ReceiptText/>} hint={'按模型标准价估算 USD，非订阅扣款。免费预检 '+t.free+' 条不计入均价。'}>
        <span>平均每条 {usd(t.priced?(t.cost??0)/t.priced:null,3)}</span>
        <span>已定价 {fmt(t.priced)} / {fmt(t.priced+t.unpriced)} 条{t.free?' · 免费 '+t.free+' 条':''}</span>
      </Card>
    </div>
    {!t.count&&<section className="card empty">没有匹配的用量记录，请切换时间、模型或项目。</section>}
    {t.count>0&&<Heat d={d}/>}
    {d.models.length>0&&<Health d={d} choose={choose}/>}
    {t.count>0&&<>
      <div className="pair"><Donut d={d} m={0} choose={choose}/><Donut d={d} m={2} choose={choose}/></div>
      <Projects d={d} choose={project=>change({project:filter.project===project?'':project})}/>
      <section className="card" id="models"><header><h2>模型明细</h2><span className="end fine">首字按有计时的轮次取均值，吞吐含工具等待和推理</span></header>
      <div className="scroll"><table><thead><tr>{['模型','计量记录','输入','缓存命中','输出','其中推理','平均首字','整轮吞吐','参考费用'].map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{d.models.filter(m=>m.count>0).map(m=><tr key={m.name}><td><button className="link mono" onClick={()=>choose(m.name)}>{label(m.name)}</button></td><td>{fmt(m.count)}</td><td>{short(m.input)}</td><td>{pct(m.cached,m.input)}</td><td>{short(m.output)}</td><td>{short(m.reasoning)}</td><td>{duration(m.ttft/m.samples)}</td><td title="完整轮次的输出量除以总耗时，非模型纯解码速度">{m.timedMs>0?(m.timedTokens*1000/m.timedMs).toFixed(1)+' t/s':'—'}</td><td>{usd(m.cost)}</td></tr>)}</tbody></table></div></section>
      <section className="card savings"><Info size={16}/>按未缓存输入单价对比，所选范围内的缓存复用约节省 <b>{usd(t.saved)}</b>。此项不代表实际账单。</section>
    </>}
  </>
}
