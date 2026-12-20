import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {tmpdir} from 'node:os'

export function createDemo() {
  const root = mkdtempSync(join(tmpdir(), 'codex-powertools-demo-'))
  const sessions = join(root, 'sessions')
  mkdirSync(sessions)
  const projects = ['atlas-web', 'studio-cli', 'docs-site', 'orbit-lab', 'design-kit']
  const models = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.4-mini']
  const now = Math.floor(Date.now()/60000)*60000
  let seed = 109
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2**32)
  const day = 86400000
  for (const [i,project] of projects.entries()) {
    const events = []
    const emit = (ms,type,payload) => events.push(JSON.stringify({timestamp:new Date(ms).toISOString(), type, payload}))
    const event = (ms,type,props) => emit(ms, 'event_msg', {type,...props})
    const start = now-28*day
    const cwd = '/demo/'+project
    emit(start, 'session_meta', {id:'demo-'+i,cwd})
    for (let d=0; d<28; d++) {
      const activity = [.95,.62,.39,.25,.17][i] * (.15+rand()**2)
      const turns = Math.ceil(28*activity)
      for(let j=0;j<turns;j++){
        const t = Math.floor(start+day*(d+(.16+.8*(j+rand())/turns)))
        const pick = rand()
        const model = models[pick<.4?0:pick<.7?1:pick<.88?2:3]
        const turn_id = 'demo-'+i+'-'+d+'-'+j
        event(t,'task_started',{turn_id})
        emit(t+1,'turn_context',{turn_id,model,cwd,effort:rand()<.6?'medium':'high'})
        const n=1+Math.floor(rand()*7)
        for(let k=1;k<=n;k++){
          const input = 3500 + Math.floor(rand()*74000)
          const output = 160 + Math.floor(rand()*1550)
          const last_token_usage = {
            input_tokens:input, cached_input_tokens:Math.floor(input*(.66+rand()*.33)),
            output_tokens:output, reasoning_output_tokens:Math.floor(output*.28), total_tokens:input+output
          }
          const sample=t+10000*k
          const cycle=Math.floor((sample-start)/(day*7))
          const resets_at=Math.floor((start+(cycle+1)*day*7)/1000)
          const used_percent=Math.floor((sample-start-cycle*day*7)/(day*7)*58)
          event(sample, 'token_count', {info:{last_token_usage,model_context_window:256000},
            rate_limits:{limit_id:'codex',primary:{window_minutes:10080,used_percent,resets_at}}})
        }
        const duration_ms=n*10000+8000
        const status=rand()
        event(t+duration_ms,status<.009?'error':status<.022?'turn_aborted':'task_complete',
          {turn_id,duration_ms,time_to_first_token_ms:Math.floor(360+rand()*1650)})
      }
    }
    writeFileSync(join(sessions,project+'.jsonl'),events.join('\n')+'\n')
  }
  process.env.CODEX_HOME=root
  process.env.POWERTOOLS_DATA_DIR=join(root,'index')
  const shots=resolve('.data','demo')
  mkdirSync(shots,{recursive:true})
  return {root,shots}
}
