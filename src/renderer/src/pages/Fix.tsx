import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Check, CircleAlert, CircleCheck, ExternalLink } from 'lucide-react'
import { diffLines, type Fix, type FixState } from '../../../shared/fix'
import { api, useData } from '../api'
import { Act, Head } from '../ui'

const KIND: Record<Fix['kind'], string> = { code: 'File change', pr: 'Pull request text', disagree: 'Claude disagrees', manual: 'Needs you' }

/** Unsent text, edits and approvals survive leaving the page. */
const kept = new Map<string, unknown>()
function useKept<T>(key: string, first: T) {
  const [v, set] = useState<T>(() => (kept.has(key) ? kept.get(key) as T : first))
  useEffect(() => { kept.set(key, v) }, [key, v])
  return [v, set] as const
}

function PrText({ f, s, locked }: { f: Fix; s: FixState; locked: boolean }) {
  const [title, setTitle] = useKept(`${f.id}title`, f.title ?? ''), [desc, setDesc] = useKept(`${f.id}desc`, f.description ?? '')
  return <>
    <label className="field"><span>Title</span><small>Now: {s.pr?.title}</small><input value={title} disabled={locked} onChange={(e) => setTitle(e.target.value)} /></label>
    <label className="field"><span>Description</span><textarea rows={5} value={desc} disabled={locked} onChange={(e) => setDesc(e.target.value)} /></label>
    {s.pr?.description && <details><summary>Current description, which this replaces</summary><p className="muted pre">{s.pr.description}</p></details>}
    <Act kind="primary" disabled={locked || !!f.problem} run={() => api.fixSavePr(s.pr!.id, s.version, f.id, title, desc)}>Update pull request</Act>
  </>
}

const STATUS: Partial<Record<FixState['phase'], string>> = { loading: 'Reading the findings and downloading the branch', thinking: 'Claude is working on the fixes', applying: 'Applying what you approved' }

export function FixPage({ id, back }: { id: number; back: () => void }) {
  const [s] = useData(() => api.fix(id), 'fix')
  const [ok, setOk] = useKept<string[]>(`${id}ok`, [])
  const [msg, setMsg] = useKept(`${id}msg`, ''), [commit, setCommit] = useKept(`${id}commit`, '')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { if (s?.message) setCommit((c) => c || s.message) }, [s?.message])
  useEffect(() => { if (s) setOk((o) => (o.every((x) => s.fixes.some((f) => f.id === x && !f.applied)) ? o : o.filter((x) => s.fixes.some((f) => f.id === x && !f.applied)))) }, [s])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [s?.chat.length, s?.phase])
  if (!s) return null
  const working = STATUS[s.phase], busy = s.phase !== 'ready'
  const usable = s.fixes.filter((f) => f.kind === 'code' && !f.problem && !f.applied)
  const say = () => { const t = msg.trim(); if (t && !busy) { setMsg(''); void api.fixChat(id, t).catch(() => setMsg(t)) } }
  return (
    <div className="fixview">
      <header>
        <button className="link" onClick={back}><ArrowLeft size={14} />PR Radar</button>
        <Head title={s.pr?.title ?? 'Review fixes'} sub={s.pr && `${s.pr.repo} #${s.pr.id}, ${s.pr.branch} into ${s.pr.target}`}>
          {s.pr && <button className="btn" onClick={() => void api.openDevOps(s.pr!.url)}><ExternalLink size={15} />Open in DevOps</button>}
          {s.phase === 'error' && s.fixes.length > 0 && <Act kind="primary" run={() => api.fixOpen(id)}>Try again</Act>}
          <Act run={() => { if (!s.fixes.length || confirm('Start over? This replaces the current fixes and chat for this pull request.')) void api.fixStart(id).catch(() => {}) }} disabled={!!working}>Start over</Act>
        </Head>
        {s.error && <p className="note bad" role="alert"><CircleAlert size={16} />{s.error}</p>}
        {s.done && <p className="note" role="status"><CircleCheck size={16} />{s.done}</p>}
      </header>
      <section className="fixes">
        <div className="list">
          {s.fixes.map((f) => (
        <article key={f.id} className={ok.includes(f.id) ? 'yes' : ''}>
          <div className="row between"><small>{f.severity !== 'None' && `${f.severity}, `}{KIND[f.kind].toLowerCase()}</small>{f.applied && <small className="ok"><Check size={13} />{f.applied}</small>}</div>
          <h2>{f.finding}</h2><p>{f.explanation}</p>
          {(f.problem || f.warning) && <p className="warn">{f.problem ? `Cannot be applied: ${f.problem} Ask Claude in the chat to try again.` : f.warning}</p>}
          {f.kind === 'code' && f.edits.map((e, i) => <figure key={i}><figcaption className="mono">{e.file}{e.line ? `, line ${e.line}` : ''}</figcaption>
            <pre tabIndex={0}>{diffLines(e).map((l, k) => <span key={k} className={l.kind === '+' ? 'add' : l.kind === '-' ? 'del' : ''}>{l.kind} {l.text}{'\n'}</span>)}</pre></figure>)}
          {f.kind === 'pr' && !f.applied && <PrText f={f} s={s} locked={busy} />}
          {f.kind === 'code' && !f.problem && !f.applied && <button className="btn" aria-pressed={ok.includes(f.id)} disabled={busy} onClick={() => setOk(ok.includes(f.id) ? ok.filter((x) => x !== f.id) : [...ok, f.id])}>{ok.includes(f.id) ? <><Check size={15} />Approved</> : 'Approve this fix'}</button>}
        </article>))}
          {!s.fixes.length && <p className="muted">{working ? 'Your fixes will appear here. You can leave this page while Claude works.' : 'There are no fixes yet.'}</p>}
          {s.notes.map((n) => <p key={n} className="muted">{n}</p>)}
        </div>
        {usable.length > 0 && <footer>
          <label className="field"><span>Commit message</span><input value={commit} disabled={busy} onChange={(e) => setCommit(e.target.value)} /></label>
          <div className="row wrap"><Act kind="primary" disabled={busy || !ok.length} run={() => api.fixPush(id, s.version, ok, commit)}>Commit and push {ok.length || ''}</Act>
            <Act disabled={busy || !ok.length || !s.local?.onBranch} title={s.local?.onBranch ? undefined : 'Your folder is on another branch'} run={() => api.fixLocal(id, s.version, ok)}>Put in my files</Act>
            {ok.length < usable.length && <button className="link" disabled={busy} onClick={() => setOk(usable.map((f) => f.id))}>Approve all {usable.length}</button>}</div>
          <small>These fixes have not been built or tested.{!s.local?.onBranch && ' Your folder is on another branch, so they can only be pushed.'}</small>
        </footer>}
      </section>
      <aside className="talk">
        <div className="chat" aria-live="polite">
          {!s.chat.length && !working && <p className="muted">Ask Claude to change a fix, or to explain one.</p>}
          {s.chat.map((c, i) => <p key={i} className={c.role}>{c.text}</p>)}
          {working && <p className="assistant pulse" role="status">{working}</p>}
          <div ref={end} />
        </div>
        <form className="say" onSubmit={(e) => { e.preventDefault(); say() }}><textarea rows={3} value={msg} aria-label="Ask for a change" placeholder="Keep the old method name" onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); say() } }} /><button className="btn primary" aria-label="Send" disabled={busy || !msg.trim()}><ArrowUp size={16} /></button></form>
      </aside>
    </div>
  )
}
