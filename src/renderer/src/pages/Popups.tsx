import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { planErrors, planWarnings, total } from '../../../shared/tasks'
import { api, useData, useEvent } from '../api'
import { Logo } from '../ui'

export function DailyPopup() {
  const [s] = useData(api.daily, 'daily')
  const [err, setErr] = useState('')
  if (!s) return null
  const errs = planErrors(s.plan), warns = planWarnings(s.plan, s.loggedHours, s.dayHours, s.soFar)
  const act = (p: Promise<unknown>) => void p.catch((e) => setErr(e.message))
  const edit = <button className="btn" onClick={() => act(api.show('daily'))}>{s.plan.length ? 'Edit or add work' : 'Open daily log'}</button>
  const made = s.results.filter((r) => r.status === 'created').length
  return (
    <div className="popup">
      <header><Logo size={18} /><b>Your day</b><span>{total(s.plan) || made ? `${s.phase === 'done' ? '' : `${total(s.plan)} h drafted`}` : ''}</span></header>
      {s.phase === 'done' ? <><div className="fill center"><h2>Logged</h2><p>{made} {made === 1 ? 'task' : 'tasks'} created{s.results.length > made ? `, ${s.results.length - made} already there` : ''}.</p><p className="muted">You can still change them today or tomorrow.</p></div><footer><button className="btn primary" onClick={() => act(api.closePopup())}>Close</button><button className="btn" onClick={() => act(api.show('daily'))}>Change or add something</button></footer></>
        : s.phase === 'creating' ? <div className="fill center"><LoaderCircle className="spin" /><p>Creating task {s.results.length + 1} of {s.plan.length}</p></div>
        : <>
          <div className="fill">
            <h2>{s.plan.length ? 'Is this what you did today?' : s.error ? 'I could not draft your day' : 'What did you work on?'}</h2>
            {(err || s.error) && <p className="bad" role="alert">{err || s.error}</p>}
            {!s.plan.length && !s.error && <p className="muted">{s.chat.at(-1)?.text}</p>}
            <ul className="mini">{s.plan.map((t, i) => <li key={i}><b>{t.hours} h</b><span>{t.title}<small>{t.parent ? `${t.parent} ${t.parentTitle ?? ''}` : t.group}</small></span></li>)}</ul>
            {s.plan.length > 0 && [...errs, ...warns].map((w) => <p key={w} className="warn">{w}</p>)}
          </div>
          <footer>
            {s.plan.length > 0 && !errs.length ? <><button className="btn primary" onClick={() => act(api.dailyApprove(s.plan))}>Yes, log {s.plan.length === 1 ? 'it' : `all ${s.plan.length}`}</button>{edit}</> : edit}
            <span className="grow" />
            <button className="link" onClick={() => act(api.dailySnooze(15))}>In 15 min</button><button className="link" onClick={() => act(api.dailySkip())}>Not today</button>
          </footer></>}
    </div>
  )
}

export function BootPopup() {
  const [left, setLeft] = useState(10)
  const [steps] = useData(api.steps)
  useEffect(() => {
    if (left <= 0) { void api.runAll(); return }
    const t = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(t)
  }, [left])
  const on = steps?.filter((s) => s.enabled) ?? []
  return (
    <div className="popup">
      <header><Logo size={18} /><b>Zen Strike</b></header>
      <div className="fill"><h2>Starting your workspace in {left}</h2><p className="muted clamp">{on.map((s) => s.name).join(', ')}</p></div>
      <footer><button className="btn primary" onClick={() => void api.runAll()}>Start now</button><button className="btn" onClick={() => void api.closePopup()}>Not this time</button></footer>
    </div>
  )
}

/** Type what happened, press Enter, carry on. Claude reads these when it drafts the day. */
export function NotePopup() {
  const [text, setText] = useState(''), [err, setErr] = useState('')
  const [notes] = useData(api.notes, 'notes')
  const save = () => { if (text.trim()) api.addNote(text).then(() => api.closePopup(), (e) => setErr(e.message)) }
  return (
    <form className="notepop" onSubmit={(e) => { e.preventDefault(); save() }}>
      <header><Logo size={18} /><b>What should today's log remember?</b><span>{notes?.length ? `${notes.length} noted today` : ''}</span></header>
      <textarea autoFocus maxLength={1000} value={text} aria-label="New note" placeholder="Attended a 30 minute meeting with the BA" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') void api.closePopup(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() } }} />
      <footer>{err ? <small className="bad" role="alert">{err}</small> : <small><kbd>Enter</kbd> save, <kbd>Esc</kbd> close. Claude uses it in today's draft.</small>}<button className="btn primary" disabled={!text.trim()}>Save note</button></footer>
    </form>
  )
}

export function HintPopup() {
  const [text, setText] = useState('')
  useEvent('hint', setText)
  return <div className="hintpop"><Logo size={20} />Now press {text.split('\n').filter(Boolean).map((l, i) => { const [k, what] = l.split('|'); return <span key={l}>{i > 0 && 'or '}<kbd>{k}</kbd> to {what}</span> })}</div>
}

export function QuickPopup() {
  const [text, setText] = useState('')
  return (
    <form className="quick" onSubmit={(e) => { e.preventDefault(); void api.addTodo(text).then(() => api.closePopup()) }}>
      <Logo size={22} /><input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && void api.closePopup()} placeholder="Add a to-do, then press Enter" aria-label="New to-do" />
    </form>
  )
}
