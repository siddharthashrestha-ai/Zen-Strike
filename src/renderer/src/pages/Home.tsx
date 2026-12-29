import { useState } from 'react'
import { ArrowRight, CalendarClock, Play } from 'lucide-react'
import type { DailyState } from '../../../shared/types'
import { total } from '../../../shared/tasks'
import { api, useData } from '../api'
import type { Page } from '../main'
import { Act, Enso, Keys } from '../ui'
import { Setup } from './Setup'
import { openDay } from './Daily'

const STATUS: Record<DailyState['phase'], string> = {
  idle: 'Nothing drafted yet.', gathering: "Reading today's work.", drafting: 'Claude is drafting your tasks.', ready: 'Your draft is ready to review.',
  creating: 'Creating tasks in DevOps.', done: 'Today is logged. Nice work.', error: 'The draft needs your attention.'
}

/** A working day without any hours, while there is still time to log it. */
function MissedDay({ days, go }: { days: number[]; go: (p: Page) => void }) {
  const [recent] = useData(api.dailyRecent)
  const [off, setOff] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('days-off') ?? '[]') } catch { return [] } })
  const missed = recent?.slice(1, 2).find((d) => !d.hours && days.includes(new Date(`${d.day}T12:00`).getDay()) && !off.includes(d.day))
  if (!missed) return null
  return <section className="missing missed"><CalendarClock size={20} /><div><h2>Nothing is logged for yesterday</h2><p className="muted">You can still log it now.</p></div>
    <button className="btn quiet" onClick={() => { const next = [missed.day, ...off].slice(0, 10); localStorage.setItem('days-off', JSON.stringify(next)); setOff(next) }}>I was off</button>
    <button className="btn primary" onClick={() => { openDay(missed.day); go('daily') }}>Log yesterday</button></section>
}

function MissingTools() {
  const [t] = useData(() => api.tools(), 'tools')
  return t && (!t.claude || !t.signedIn || !t.git) ? <section className="missing"><h2>Finish setting up this computer</h2><Setup onlyMissing /></section> : null
}

export function Home({ go }: { go: (p: Page) => void }) {
  const [daily] = useData(api.daily, 'daily')
  const [cfg] = useData(api.getSettings, 'settings')
  const [todos, reload] = useData(api.todos, 'todos')
  const [steps] = useData(api.steps)
  const [procs] = useData(api.procs, 'procs')
  if (!daily || !cfg || !todos || !steps) return null
  const h = new Date().getHours()
  const open = todos.filter((t) => !t.done).sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high'))
  const ready = cfg.hasPat && cfg.settings.daily.url && cfg.settings.daily.workspace
  const live = procs?.filter((p) => p.status === 'running') ?? []
  const names = { open: 'Open Zen Strike', format: 'Format selected JSON', unescape: 'Unescape selected JSON', todo: 'Quick to-do', note: "Note for today's log" }
  return (
    <div className="home">
      <p className="date">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h1>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}</h1>
      <section className="day">
        <Enso logged={daily.loggedHours} draft={total(daily.plan)} day={daily.dayHours} size={148} />
        <div>
          <h2>{ready ? STATUS[daily.phase] : 'Connect DevOps to log your day'}</h2>
          <p>{!ready ? 'Import your existing daily-tasks setup, or add your token and workspace.' : cfg.settings.daily.enabled ? `Your end-of-day card appears at ${cfg.settings.daily.time}.` : 'The end-of-day card is off. Turn it on in Settings.'}</p>
          <button className="btn primary" onClick={() => go(ready ? 'daily' : 'settings')}>{ready ? 'Open daily log' : 'Set up'}<ArrowRight size={15} /></button>
        </div>
      </section>
      {ready && <MissedDay days={cfg.settings.daily.days} go={go} />}
      <MissingTools />
      <div className="two">
        <section>
          <h2>Next up</h2>
          {open.slice(0, 5).map((t) => (
            <label key={t.id} className="check"><input type="checkbox" checked={false} onChange={() => void api.saveTodos(todos.map((x) => (x.id === t.id ? { ...x, done: true, completed: new Date().toISOString() } : x))).then(reload)} /><span>{t.text}</span></label>))}
          {!open.length && <p className="muted">No open to-dos. Press {cfg.settings.shortcuts.todo || 'the quick to-do shortcut'} in any app to add one.</p>}
          {open.length > 5 && <button className="link" onClick={() => go('todos')}>See all {open.length}</button>}
        </section>
        <section>
          <h2>Workspace</h2>
          {steps.length ? <>
            <p className="muted">{live.length ? `Running: ${live.map((p) => p.name).join(', ')}` : `${steps.filter((s) => s.enabled).length} ${steps.filter((s) => s.enabled).length === 1 ? 'step' : 'steps'} ready to start.`}</p>
            <div className="row"><Act run={async () => { await api.runAll(); go('launch') }}><Play size={15} />Start my workspace</Act><button className="link" onClick={() => go('launch')}>Edit steps</button></div>
          </> : <><p className="muted">Open your projects and dev servers together, now or when Windows starts.</p><button className="btn" onClick={() => go('launch')}>Set up Launchpad</button></>}
          {Object.values(cfg.settings.shortcuts).some(Boolean) && <h2 className="gap">Shortcuts</h2>}
          <dl className="keys">{(Object.keys(names) as (keyof typeof names)[]).filter((k) => cfg.settings.shortcuts[k]).map((k) => {
            const bad = cfg.hotkeys.find((x) => x.action === k && !x.ok)
            return <div key={k}><dt>{names[k]}{bad && <small className="bad">{bad.reason}</small>}</dt><dd><Keys value={cfg.settings.shortcuts[k]} /></dd></div>
          })}</dl>
        </section>
      </div>
    </div>
  )
}
