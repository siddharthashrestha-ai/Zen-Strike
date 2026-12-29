import { useContext, useDeferredValue, useEffect, useState } from 'react'
import { ExternalLink, Lock, Plus, Search } from 'lucide-react'
import type { BrainFile, HistoryHit } from '../../../shared/types'
import { api, useData } from '../api'
import { Act, ago, bytes, Empty, Field, Head, Toast } from '../ui'

const TABS = [['overview', 'Overview'], ['skill', 'Skills'], ['memory', 'Memory'], ['instructions', 'Instructions'], ['history', 'Conversations']] as const

function Files({ files, reload, kind }: { files: BrainFile[]; reload: () => void; kind: BrainFile['kind'] }) {
  const toast = useContext(Toast)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<BrainFile>()
  const [orig, setOrig] = useState('')
  const [text, setText] = useState('')
  const [making, setMaking] = useState(false)
  const [n, setN] = useState({ name: '', description: '', body: '' })
  const dirty = !!sel && text !== orig
  const pick = async (f: BrainFile) => {
    if (dirty && !confirm('Leave without saving your changes?')) return
    try { const t = await api.brainRead(f.path); setSel(f); setOrig(t); setText(t); setMaking(false) } catch (e) { toast((e as Error).message, true) }
  }
  const list = files.filter((f) => f.kind === kind && `${f.name} ${f.description} ${f.scope}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="files">
      <div className="filelist">
        <div className="find"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter files" />{kind === 'skill' && <button className="link" onClick={() => setMaking(true)}><Plus size={14} />New skill</button>}</div>
        <ul>{list.map((f, i) => <li key={f.path}>{f.scope !== list[i - 1]?.scope && <h3>{f.scope}</h3>}<button aria-pressed={sel?.path === f.path && !making} onClick={() => void pick(f)}><b>{f.name}{!f.editable && <Lock size={12} aria-label="Read only" />}</b><small>{f.description || bytes(f.bytes)}</small></button></li>)}</ul>
        {!list.length && <p className="muted pad">{q ? 'No match.' : kind === 'memory' ? 'Claude has not saved any memories yet.' : 'Nothing here yet.'}</p>}
      </div>
      {making ? <section className="editor pad">
        <h2>New skill</h2>
        <Field label="Name" hint="You run it by typing / and this name."><input value={n.name} placeholder="review-sql" onChange={(e) => setN({ ...n, name: e.target.value })} /></Field>
        <Field label="When should Claude use it?"><input value={n.description} placeholder="Use when I ask for a stored procedure review" onChange={(e) => setN({ ...n, description: e.target.value })} /></Field>
        <Field label="Instructions"><textarea rows={12} value={n.body} placeholder="The steps Claude should follow" onChange={(e) => setN({ ...n, body: e.target.value })} /></Field>
        <div className="row"><Act kind="primary" done="Skill created. New Claude sessions can use it." disabled={!n.name.trim() || !n.description.trim() || !n.body.trim()} run={async () => { await api.createSkill(n.name, n.description, n.body); setMaking(false); setN({ name: '', description: '', body: '' }); reload() }}>Create skill</Act><button className="btn" onClick={() => setMaking(false)}>Cancel</button></div>
      </section> : sel ? <section className="editor">
        <div className="row bar"><span className="mono grow clip" title={sel.path}>{sel.path}</span><button className="icon" title="Show in folder" aria-label="Show in folder" onClick={() => void api.reveal(sel.path)}><ExternalLink size={15} /></button>
          {sel.editable ? <Act kind="primary" disabled={!dirty} done="Saved. The old version is in Zen Strike's backups." run={async () => { await api.brainWrite(sel.path, orig, text); setOrig(text); reload() }}>Save</Act> : <span className="muted">Generated, read only</span>}</div>
        <textarea className="mono" spellCheck={false} readOnly={!sel.editable} value={text} aria-label={sel.name} onChange={(e) => setText(e.target.value)} />
      </section> : <Empty title="Pick a file">Read or edit what Claude knows. Every save keeps a backup.</Empty>}
    </div>
  )
}

function History() {
  const [q, setQ] = useState('')
  const dq = useDeferredValue(q)
  const [hits, setHits] = useState<HistoryHit[]>()
  useEffect(() => { let on = true; const t = setTimeout(() => void api.history(dq).then((h) => on && setHits(h)), 150); return () => { on = false; clearTimeout(t) } }, [dq])
  return (
    <div className="history">
      <div className="find big"><Search size={16} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search everything you have asked Claude" aria-label="Search your conversations" /></div>
      <ul>{hits?.map((h, i) => <li key={i}><div><p>{h.text}</p><small>{h.project}, {ago(h.timestamp)}</small></div>{h.resumable && <Act run={() => api.resume(h.project, h.sessionId)}>Resume</Act>}</li>)}</ul>
      {hits && !hits.length && <Empty title="No match">Try fewer or shorter words.</Empty>}
      {hits?.length === 100 && <p className="muted">Showing the latest 100. Add a word to narrow it down.</p>}
    </div>
  )
}

export function Brain() {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('overview')
  const [o, reload, err] = useData(api.brain)
  const toast = useContext(Toast)
  const max = Math.max(1, ...(o?.projects.map((p) => p.bytes) ?? []))
  return (
    <div className="brain">
      <Head title="Claude brain" sub={o?.root} />
      <div className="tabs" role="tablist">{TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}{o && id !== 'overview' && id !== 'history' && <span>{o.files.filter((f) => f.kind === id).length}</span>}</button>)}</div>
      {err && <p className="note bad">{err}</p>}
      {tab === 'history' ? <History /> : !o ? <p className="muted pulse">Reading your Claude folder</p> : tab === 'overview' ? <div className="over">
        <section><h2>What Claude loads before you type</h2><p className="muted">Estimated tokens used in every new session. A lighter load leaves more room for your work.</p>
          {o.context.map((c) => <details key={c.path} open={c.tokens > 0}><summary><b>{c.name}</b><span>{c.tokens.toLocaleString()} tokens</span></summary>
            <ul className="bars">{c.parts.map((p) => <li key={p.path}><span className="clip mono" title={p.path}>{p.path.split(/[\\/]/).slice(-3).join('/')}</span><i style={{ width: `${(p.tokens / Math.max(1, c.parts[0].tokens)) * 100}%` }} /><b>{p.tokens.toLocaleString()}</b></li>)}</ul></details>)}
        </section>
        <section><h2>Projects on disk</h2>
          <ul className="bars">{o.projects.map((p) => <li key={p.slug}><span className="clip" title={p.slug}>{p.name}<small>{p.sessions} {p.sessions === 1 ? 'conversation' : 'conversations'}, last used {ago(p.modified)}</small></span><i style={{ width: `${(p.bytes / max) * 100}%` }} /><b>{bytes(p.bytes)}</b></li>)}</ul>
          {o.temp.count > 0 && <div className="note"><div><b>{o.temp.count} empty leftover {o.temp.count === 1 ? 'folder' : 'folders'}</b><p>The "remember" plugin left them behind. They hold no files, so removing them loses nothing.</p></div>
            <Act run={async () => { const n = await api.cleanTemp(); reload(); toast(`Removed ${n} empty folders.`) }}>Remove empty folders</Act></div>}
        </section>
      </div> : <Files key={tab} kind={tab} files={o.files} reload={reload} />}
    </div>
  )
}
