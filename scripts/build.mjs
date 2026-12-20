import {build} from 'esbuild'
import {existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
for (const dir of ['dist','plugin/dist','plugin/server','server']) mkdirSync(dir,{recursive:true})
const rust = '.tools/rust/bin/rustc.exe'
const compile = existsSync(rust) ? rust : 'rustc'
if(existsSync(rust) || !existsSync('server/rollup.wasm') || process.argv.includes('--rust')){
  execFileSync(compile,['--edition=2021','--crate-type=cdylib','--target','wasm32-unknown-unknown','-C','opt-level=3','-C','panic=abort','-C','strip=symbols','core/rollup.rs','-o','server/rollup.wasm'],{stdio:'inherit'})
}
const result=await build({entryPoints:['src/main.tsx'],bundle:true,jsx:'automatic',outfile:'dist/app.js',write:false,minify:true,legalComments:'eof',target:'chrome113',define:{'process.env.NODE_ENV':'"production"'}})
const get=ext=>result.outputFiles.find(x=>x.path.endsWith('.'+ext)).text
const html='<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Codex PowerTools · 用量统计</title><style>'+get('css')+'</style></head><body><div id="root"></div><script>'+get('js').replace(/<\/script/gi,'<\\/script')+'</script></body></html>'
writeFileSync('dist/index.html',html)
copyFileSync('dist/index.html','plugin/dist/index.html')
for(const f of readdirSync('server').filter(f=>/\.(wasm|mjs)$/.test(f)&&f!=='local.mjs'))copyFileSync('server/'+f,'plugin/server/'+f)
console.log('PowerTools built',Math.round(Buffer.byteLength(html)/1024),'KiB')
