import { useContext, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, AppWindow, Code, FolderOpen, Globe, Play, Plus, Square, SquareTerminal, Trash2 } from 'lucide-react'
import type { LaunchKind, LaunchStep, ProcInfo } from '../../../shared/types'
import { api, useData, useEvent } from '../api'
import { Act, Check, Empty, Field, Head, Toast } from '../ui'

const KINDS: Record<LaunchKind, { label: string; icon: typeof Code; target: string }> = {
  vscode: { label: 'Open in VS Code', icon: Code, target: 'Folder or workspace file' }, command: { label: 'Run a command', icon: SquareTerminal, target: 'Run in folder' },
  app: { label: 'Open an app or file', icon: AppWindow, target: 'App or file' }, url: { label: 'Open a website', icon: Globe, target: 'Address' }
}
const LABEL: Record<ProcInfo['status'], string> = { waiting: 'Waiting', running: 'Running', opened: 'Opened', exited: 'Finished', failed: 'Failed', stopped: 'Stopped' }

export function Launch() {
  const toast = useContext(Toast)
  const [loaded] = useData(api.steps)
  const [steps, setSteps] = useState<LaunchStep[]>()
  const [procs] = useData(api.procs, 'procs')
  const [cfg] = useData(api.getSettings, 'settings')
  const [sel, setSel] = useState<string>()
  const [log, setLog] = useState('')
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => { if (loaded && !steps) { setSteps(loaded); setSel(loaded[0]?.id) } }, [loaded, steps])
  useEffect(() => { setLog(''); if (sel) void api.log(sel).then(setLog) }, [sel])
  useEvent('log', (id: string) => { if (id === sel) void api.log(id).then(setLog) })
  useEffect(() => { const b = box.current; if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = b.scrollHeight }, [log])
  if (!steps || !cfg) return null

  const save = (next: LaunchStep[]) => { setSteps(next); api.saveSteps(next).catch((e) => toast(e.message, true)) }
  const patch = (id: string, p: Partial<LaunchStep>) => save(steps.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const move = (i: number, d: number) => { const n = [...steps]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); save(n) }
  const add = () => { const s: LaunchStep = { id: crypto.randomUUID(), kind: 'command', name: 'New step', target: cfg.settings.daily.workspace, command: '', delay: 0, enabled: true }; save([...steps, s]); setSel(s.id) }
  const find = async () => {
    const dir = cfg.settings.daily.workspace || await api.pickFolder()
    if (!dir) return
    const found = await api.suggestSteps(dir)
    const have = new Set(steps.map((s) => `${s.kind}|${s.target}|${s.command ?? ''}`.toLowerCase()))
    const fresh = found.filter((s) => !have.has(`${s.kind}|${s.target}|${s.command ?? ''}`.toLowerCase()))
    save([...steps, ...fresh])
    setSel((x) => x ?? fresh[0]?.id)
    toast(fresh.length ? `Added ${fresh.length} steps. Nothing has been started.` : 'Everything I found is already in your list.')
  }
  const proc = (id: string) => procs?.find((p) => p.id === id)
  const cur = steps.find((s) => s.id === sel), curProc = sel ? proc(sel) : undefined
  const waiting = procs?.some((p) => p.status === 'waiting')
  return (
    <div className="split launch">
      <Head title="Launchpad" sub="Runs top to bottom. Each step can wait before it starts.">
        <Act run={find}><FolderOpen size={15} />Find my projects</Act>
        <button className="btn" onClick={add}><Plus size={15} />Add step</button>
        {waiting ? <Act run={api.cancelWaiting}>Cancel waiting steps</Act> : <Act kind="primary" run={api.runAll} disabled={!steps.some((s) => s.enabled)}><Play size={15} />Start all</Act>}
      </Head>
      {!steps.length ? <Empty title="Start your day with one press">Zen Strike can find the VS Code folders, Angular app and .NET API in your workspace and list them here for you to check.</Empty> : <>
        <ol className="steps">
          {steps.map((s, i) => {
            const K = KINDS[s.kind], p = proc(s.id)
            return (
              <li key={s.id} className={`${s.id === sel ? 'sel' : ''} ${s.enabled ? '' : 'off'}`}>
                <button className="pick" aria-pressed={s.id === sel} onClick={() => setSel(s.id)}><K.icon size={18} /><span><b>{s.name}</b><small>{s.command || s.target}</small></span></button>
                {p && <span className={`state ${p.status}`}>{LABEL[p.status]}</span>}
                {p?.status === 'running' ? <button className="icon" title="Stop" aria-label={`Stop ${s.name}`} onClick={() => void api.stopStep(s.id)}><Square size={15} /></button>
                  : <button className="icon" title="Start" aria-label={`Start ${s.name}`} onClick={() => { setSel(s.id); api.runStep(s.id).catch((e) => toast(e.message, true)) }}><Play size={15} /></button>}
                <button className="icon" title="Move up" aria-label={`Move ${s.name} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                <button className="icon" title="Move down" aria-label={`Move ${s.name} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
              </li>)
          })}
        </ol>
        {cur && <section className="detail" key={cur.id}>
          <div className="form2">
            <Field label="Name"><input value={cur.name} onChange={(e) => patch(cur.id, { name: e.target.value })} /></Field>
            <Field label="What it does"><select value={cur.kind} onChange={(e) => patch(cur.id, { kind: e.target.value as LaunchKind })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
          </div>
          <Field label={KINDS[cur.kind].target}><div className="row"><input className="grow mono" value={cur.target} onChange={(e) => patch(cur.id, { target: e.target.value })} />
            {cur.kind !== 'url' && <button className="btn" type="button" onClick={async () => { const f = await (cur.kind === 'app' ? api.pickFile() : api.pickFolder()); if (f) patch(cur.id, { target: f }) }}>Browse</button>}</div></Field>
          {cur.kind === 'command' && <Field label="Command"><input className="mono" value={cur.command ?? ''} placeholder="npm start" onChange={(e) => patch(cur.id, { command: e.target.value })} /></Field>}
          <div className="row between">
            <Check label="Include in Start all" value={cur.enabled} onChange={(v) => patch(cur.id, { enabled: v })} />
            <label className="inline">Wait first <input type="number" min={0} max={600} value={cur.delay} onChange={(e) => patch(cur.id, { delay: Math.min(600, Math.max(0, Number(e.target.value) || 0)) })} /> seconds</label>
            <button className="btn quiet" disabled={curProc?.status === 'running'} onClick={() => { const n = steps.filter((s) => s.id !== cur.id); save(n); setSel(n[0]?.id) }}><Trash2 size={15} />Remove</button>
          </div>
          {(cur.kind === 'command' || log) && <pre ref={box} className="log" tabIndex={0} aria-label="Output">{log || 'Output appears here when this step runs.'}</pre>}
        </section>}
      </>}
    </div>
  )
}
