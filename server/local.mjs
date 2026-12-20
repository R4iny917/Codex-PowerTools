import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {api} from './api.mjs'

export async function serve(run=api){
  const key=randomBytes(24).toString('hex')
  const page=readFileSync(new URL('../dist/index.html',import.meta.url))
  let last=Date.now(),origin
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    const reply=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(body))}
    if('http://'+req.headers.host!==origin)return reply(403,{})
    if(req.method==='GET'&&req.url==='/'){
      res.writeHead(200,{'Content-Type':'text/html; charset=UTF-8'})
      return res.end(page)
    }
    if(req.method!=='POST'||req.url!=='/api'||req.headers.origin!==origin||req.headers['x-powertools']!==key)return reply(403,{})
    try {
      const chunks=[];let n=0
      for await (const b of req){if((n+=b.length)>65536)return reply(413,{});chunks.push(b)}
      const {action,params}=JSON.parse(Buffer.concat(chunks).toString())
      last=Date.now()
      return reply(200,await run(action,params))
    }catch{return reply(400,{message:'操作失败，请检查日期、价格设置或数据目录权限。'})}
  })
  await new Promise((ok,reject)=>server.once('error',reject).listen(0,'127.0.0.1',ok))
  origin='http://127.0.0.1:'+server.address().port
  const timer=setInterval(()=>{if(Date.now()-last>45*60_000)server.close()},30_000)
  timer.unref()
  server.on('close',()=>clearInterval(timer))
  return {server,url:origin+'/#'+key}
}
if(import.meta.main){
  const {url}=await serve()
  if(process.argv.includes('--open')&&process.platform==='win32'){
    const child=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore',detached:true})
    child.unref()
    console.log('Codex PowerTools is running locally. Press Ctrl+C to stop.')
  }else console.log(url)
}
