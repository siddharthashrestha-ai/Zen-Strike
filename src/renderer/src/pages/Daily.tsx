import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowUp, CalendarDays, Check, ChevronDown, Circle, CircleAlert, CircleCheck, FileSearch, ExternalLink, PenLine, Play, Plus, Send, StickyNote, Trash2, Undo2, UserCheck } from 'lucide-react'
import type { After, DailyState, LoggedTask, Note, PlanTask, Settings, TaskEdit } from '../../../shared/types'
import { countdown, dayKey, dayName, openDays } from '../../../shared/schedule'
import { CATEGORIES, GROUPS, planErrors, planWarnings, total } from '../../../shared/tasks'
import { api, useData, useEvent } from '../api'
import type { Page } from '../main'
import { TimePicker } from '../TimePicker'
import { Act, Enso, Keys } from '../ui'

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const inText = (day: string) => { const n = dayName(day); return n === 'Today' || n === 'Yesterday' ? n.toLowerCase() : n }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function useNow() {
  const [now, set] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => set(Date.now()), 15_000); return () => clearInterval(t) }, [])
  return now
}

function whenText(next: number, now: number) {
  const d = new Date(next), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const t = new Date(now), tomorrow = dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))
  const day = dayKey(d) === dayKey(t) ? 'today' : dayKey(d) === tomorrow ? 'tomorrow' : DAYS[d.getDay()]
  return `${day} at ${time}`
}

/** On or off, when it runs next, and the controls that change both. */
function Console({ cfg, packaged, calendar, ready, next, working, run, children }: { run: ReactNode; children: ReactNode; cfg: Settings; packaged: boolean; calendar: boolean; ready: boolean; next: number | null; working: boolean }) {
  const now = useNow(), d = cfg.daily, on = ready && d.enabled
  const save = (p: Partial<Settings['daily']>) => api.saveSettings({ ...cfg, daily: { ...d, ...p } })
  const [err, setErr] = useState('')
  const change = (p: Partial<Settings['daily']>) => void save(p).then(() => setErr(''), (e) => setErr(e.message))
  return (
    <div className="console">
      <button className="switch" role="switch" aria-checked={on} aria-label="Daily automation" disabled={!ready} onClick={() => change({ enabled: !d.enabled })}><i /></button>
      <div>
        <h1>{!ready ? 'Automation needs setup' : on ? 'Automation is on' : 'Automation is off'}</h1>
        <p className="when">{err ? <span className="bad">{err}</span> : !ready ? 'Finish the steps below to switch it on.' : working ? 'Running now' : !on ? 'Nothing runs until you switch it on.'
          : next === null ? 'Choose at least one day.' : next <= now ? 'Starting now' : <>Next run <b>{whenText(next, now)}</b>, {countdown(next - now)}</>}</p>
        {on && packaged && !cfg.openAtLogin && <p className="off">Stops after a restart, because Zen Strike does not start with Windows. <button className="link" onClick={() => void api.saveSettings({ ...cfg, openAtLogin: true }).catch((e) => setErr(e.message))}>Start it with Windows</button></p>}
      </div>
      {ready && <div className="set">
        {children}
        <TimePicker label="Run time" value={d.time} onChange={(time) => time === d.time ? void api.dailyRearm().catch((e) => setErr(e.message)) : change({ time })}><small>Days it runs</small><div className="weekdays" role="group" aria-label="Days it runs">{[1, 2, 3, 4, 5, 6, 0].map((i) => <button key={i} aria-label={DAYS[i]} title={DAYS[i]} aria-pressed={d.days.includes(i)} onClick={() => change({ days: d.days.includes(i) ? d.days.filter((x) => x !== i) : [...d.days, i] })}>{DAYS[i].slice(0, 2)}</button>)}</div></TimePicker>
        {calendar && <label className="inline" title="Draft a task for each finished meeting in your calendar"><input type="checkbox" checked={d.useMeetings} disabled={working} onChange={(e) => change({ useMeetings: e.target.checked })} />Include meetings</label>}
        {run}
      </div>}
    </div>
  )
}

/** Today or yesterday. The calendar holds the older days that are still open. */
function DaySwitch({ day, pick, s, runs }: { day: string; pick: (d: string) => void; s: DailyState; runs: number[] }) {
  const [recent, reload] = useData(api.dailyRecent), menu = useRef<HTMLDivElement>(null), days = openDays(), older = days.slice(2)
  useEffect(() => { if (!s.thinking) reload() }, [s.phase, s.thinking, s.loggedHours, reload])
  const info = (d: string) => { const x = recent?.find((y) => y.day === d); return !x ? '' : x.draft ? 'Draft waiting' : x.hours ? `${x.hours} h logged` : 'Nothing logged' }
  const missed = info(days[1]) === 'Nothing logged' && runs.includes(new Date(`${days[1]}T12:00`).getDay())
  return <div className="dayswitch" role="group" aria-label="Day to log or change">
    {days.slice(0, 2).map((d, i) => <button key={d} aria-pressed={d === day} title={info(d)} onClick={() => pick(d)}>{dayName(d)}{i === 1 && missed && <i role="img" aria-label="Nothing logged" />}</button>)}
    <button className="older" popoverTarget="older-days" aria-label="Earlier days" title="Earlier days" aria-pressed={older.includes(day)}>{older.includes(day) ? dayName(day) : <CalendarDays size={16} />}</button>
    <div ref={menu} id="older-days" popover="auto" className="daymenu">{older.map((d) => <button key={d} onClick={() => { pick(d); menu.current!.hidePopover() }}><b>{dayName(d)}</b><small>{info(d)}</small></button>)}</div>
  </div>
}

/** The four stages every run goes through, with live progress. */
function Flow({ s }: { s: DailyState }) {
  const at = { idle: -1, gathering: 0, drafting: 1, ready: 2, creating: 3, done: 4, error: s.sources.prompts + s.sources.commits + s.sources.worklog ? 1 : 0 }[s.phase]
  const steps: [string, typeof Check, string][] = [
    ['Collect', FileSearch, at === 0 && s.phase !== 'error' ? 'Reading chats, commits and DevOps' : at > 0 ? `${count(s.sources.prompts, 'chat message')}, ${count(s.sources.commits, 'commit')}${s.sources.changed ? `, ${count(s.sources.changed, 'uncommitted file')}` : ''}${s.sources.meetings ? `, ${count(s.sources.meetings, 'meeting')}` : ''}` : 'Notes, Claude chats, commits, work log'],
    ['Draft', PenLine, at === 1 && s.phase !== 'error' ? 'Claude is writing your tasks' : at > 1 ? s.thinking ? 'Claude is updating them' : at === 4 ? 'Tasks written' : `${count(s.plan.length, 'task')}, ${total(s.plan)} h` : 'Claude writes your tasks'],
    ['Approve', UserCheck, at === 2 ? 'Waiting for you' : at > 2 ? 'You said yes' : 'You say yes, or change them'],
    ['Log', Send, at === 3 ? `Creating ${Math.min(s.results.length + 1, s.plan.length)} of ${s.plan.length}` : at === 4 ? `${count(s.logged.length, 'task')} in DevOps` : 'Created and closed in DevOps']]
  return <ol className="flow" aria-label="Progress">{steps.map(([name, Icon, text], i) => {
    const fail = s.phase === 'error' && i === at, state = fail ? 'fail' : i < at ? 'done' : i === at ? `now ${i !== 2 || s.thinking ? 'live' : ''}` : ''
    return <li key={name} className={state} aria-current={i === at ? 'step' : undefined}><span className="dot">{fail ? <CircleAlert size={17} /> : i < at ? <Check size={18} /> : <Icon size={16} />}</span><b>{name}</b><small>{fail ? 'Stopped here' : text}</small></li>
  })}</ol>
}

function Week({ dayHours, phase }: { dayHours: number; phase: string }) {
  const [week, reload, err] = useData(api.dailyWeek)
  useEffect(() => { if (phase.startsWith('done')) reload() }, [phase, reload])
  const today = dayKey(new Date())
  if (err) return <section><h3>This week</h3><p className="muted">Could not read this week from DevOps. {err}</p></section>
  if (!week) return null
  const max = Math.max(dayHours, ...week.map((d) => d.hours))
  return <section><h3>This week, {total(week)} h logged in DevOps</h3>
    <ul className="week">{week.filter((d, i) => i < 5 || d.hours || d.day === today).map((d) => <li key={d.day} className={d.day === today ? 'today' : ''} title={count(d.tasks, 'task')}><div className="bar"><i style={{ height: `${(d.hours / max) * 100}%` }} /></div><span>{DAYS[new Date(`${d.day}T12:00`).getDay()].slice(0, 3)}</span><span>{d.hours ? `${d.hours} h` : d.day > today ? '' : '0 h'}</span></li>)}</ul></section>
}

const Rest = ({ ring, title, children }: { ring: ReactNode; title: string; children: ReactNode }) => <div className="rest">{ring}<div><h2>{title}</h2>{children}</div></div>

interface Logged { base: LoggedTask; changed: boolean; undo: () => void }
function TaskCard({ t, patch, remove, logged }: { t: PlanTask; patch: (p: Partial<PlanTask>) => void; remove?: () => void; logged?: Logged }) {
  const [open, setOpen] = useState(false)
  const step = (d: number) => patch({ hours: Math.min(24, Math.max(0.5, (Math.round(t.hours * 2) + d) / 2)) })
  const was = logged && logged.base.hours !== t.hours
  // Older or hand-made tasks can carry a group this list does not know. It must stay visible, not turn into another one.
  const list = (all: string[], now: string) => (all.includes(now) ? all : [now, ...all]).map((g) => <option key={g} value={g}>{g || 'Not set'}</option>)
  return (
    <article className={`task ${logged?.changed ? 'changed' : ''}`}>
      <div className="row">
        <div className="dose"><button aria-label="Less time" onClick={() => step(-1)}>−</button><input type="number" min={0.5} max={24} step={0.5} aria-label="Hours" value={t.hours} onChange={(e) => patch({ hours: Number(e.target.value) })} /><button aria-label="More time" onClick={() => step(1)}>+</button></div>
        <div className="what"><input aria-label="Title" value={t.title} title={t.title} onChange={(e) => patch({ title: e.target.value })} /><small>{was && <em>was {logged.base.hours} h. </em>}{t.group}{t.parent ? `, ${t.parent} ${t.parentTitle ?? ''}` : ''}</small></div>
        {logged?.changed && <button className="icon" title="Undo this change" aria-label={`Undo changes to ${logged.base.title}`} onClick={logged.undo}><Undo2 size={16} /></button>}
        <button className={`icon ${open ? 'turn' : ''}`} aria-expanded={open} aria-label={open ? 'Hide details' : 'Show details'} title="Details" onClick={() => setOpen(!open)}><ChevronDown size={17} /></button>
        {remove && <button className="icon" title="Remove" aria-label={`Remove ${t.title}`} onClick={remove}><Trash2 size={16} /></button>}
      </div>
      {open && <div className="more">
        <label className="field"><span>What was done</span><textarea rows={2} disabled={logged?.base.rich} value={t.description} onChange={(e) => patch({ description: e.target.value })} />{logged?.base.rich && <small>This description has formatting, so edit it in DevOps.</small>}</label>
        <div className="form3"><label className="field"><span>Story or bug</span><input inputMode="numeric" placeholder="None" disabled={!!logged} value={t.parent ?? ''} onChange={(e) => { const n = e.target.value.replace(/\D/g, '').slice(0, 9); patch({ parent: n ? Number(n) : null, parentTitle: undefined }) }} /></label>
          <label className="field"><span>Group</span><select value={t.group} onChange={(e) => patch({ group: e.target.value })}>{list(GROUPS, t.group)}</select></label>
          <label className="field"><span>Category</span><select value={t.category} onChange={(e) => patch({ category: e.target.value })}>{list(CATEGORIES, t.category)}</select></label></div>
        {logged && <button className="link" onClick={() => void api.openDevOps(logged.base.url)}><ExternalLink size={14} />Open {logged.base.id} in DevOps</button>}
      </div>}
    </article>
  )
}

/** Shows typing at once and stores it. Echoes of an older keystroke never overwrite a newer one. */
function useDraft<T>(value: T, send: (v: T) => Promise<unknown>, fail: (e: string) => void): [T, (v: T) => void] {
  const [v, set] = useState(value), sending = useRef(0)
  useEffect(() => { if (!sending.current) set(value) }, [value])
  return [v, (x) => { set(x); sending.current++; send(x).then(() => fail(''), (e) => fail(e.message)).finally(() => { sending.current-- }) }]
}

/** Notes written after the draft was made, unless they were already handed over in the chat. */
function NewNotes({ s, disabled, send }: { s: DailyState; disabled: boolean; send: (t: string) => void }) {
  const [notes] = useData(() => api.notes(s.date), 'notes')
  const said = [...s.chat, ...(s.after?.chat ?? [])].filter((c) => c.role === 'user').map((c) => c.text).join('\n')
  const fresh = (notes ?? []).slice(0, Math.max(0, (notes?.length ?? 0) - (s.sources.notes ?? 0))).filter((n) => !said.includes(n.text)).reverse()
  if (!fresh.length) return null
  return <div className="note fresh"><StickyNote size={17} /><div><b>{count(fresh.length, 'new note')} since this draft</b><p>{fresh.map((n) => n.text).join('. ')}</p></div><button className="btn" disabled={disabled} onClick={() => send(`Add ${fresh.length === 1 ? 'this note' : 'these notes'}:\n${fresh.map((n) => n.text).join('\n')}`)}>Add to my day</button></div>
}

/** What the developer jotted down today. Claude reads these when it drafts. */
function Notes({ keys, day }: { keys: string; day: string }) {
  const past = day !== openDays()[0]
  const [notes] = useData(() => api.notes(day), 'notes'), [text, setText] = useState('')
  const time = (n: Note) => new Date(n.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return <section className="notes"><h3>Notes for {inText(day)}</h3>
    <p className="muted">Claude turns these into tasks. {past ? 'Write what you remember before you draft.' : keys ? <>Press <Keys value={keys} /> in any app to add one.</> : 'Set a shortcut in Settings to add them from any app.'}</p>
    <form className="add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void api.addNote(text, day).then(() => setText('')) }}><input value={text} maxLength={1000} aria-label="New note" placeholder="Attended a 30 minute meeting with the BA" onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}><Plus size={15} />Add</button></form>
    <ul>{notes?.map((n) => <li key={n.id}><time>{n.late ? 'Added later' : time(n)}</time><span>{n.text}</span><button className="icon" aria-label={`Delete note: ${n.text}`} title="Delete" onClick={() => void api.removeNote(n.id)}><Trash2 size={15} /></button></li>)}</ul></section>
}

const HINTS: [string, string][] = [['Add a meeting', 'I attended the  meeting for 30 minutes'], ['Helped someone', 'I helped  with  for 1 hour'], ['Merge small tasks', 'Merge the smallest tasks into related ones']]

/** Puts a starter sentence in the box with the cursor where the missing words go. */
const start = (box: RefObject<HTMLTextAreaElement | null>, set: (t: string) => void, text: string) => { set(text); requestAnimationFrame(() => { const b = box.current, at = text.indexOf('  '); b?.focus(); if (at > 0) b?.setSelectionRange(at + 1, at + 1) }) }

const NONE: After = { chat: [], edits: {}, adds: [] }
const EDITABLE = ['title', 'hours', 'description', 'group', 'category'] as const
const FIXES: [string, string][] = [['Fix the hours', 'Change  to 0.5 h'], ['Add a meeting', 'I attended the  meeting for 30 minutes'], ['Reword a task', 'Reword  so it says ']]

/** The logged day stays editable. Changes wait here until they are saved to DevOps. */
function LoggedDay({ s, cfg }: { s: DailyState; cfg: Settings }) {
  const [tasks, reload, loadErr] = useData(() => api.dailyLogged(s.date))
  const [err, setErr] = useState(''), [msg, setMsg] = useState('')
  const box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null)
  const stored = s.after ?? NONE
  const [a, save] = useDraft(stored, (x) => api.dailyEditAfter(x.edits, x.adds, s.date), setErr)
  useEffect(() => { if (!s.thinking) reload() }, [s.thinking, reload])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [stored.chat.length, s.thinking])
  const now = useMemo(() => (tasks ?? []).map((base) => ({ base, t: { ...base, ...a.edits[base.id] } as LoggedTask })), [tasks, a])
  const change = (base: LoggedTask, p: Partial<PlanTask>) => {
    const next = { ...base, ...a.edits[base.id], ...p }, e: Record<string, unknown> = { rev: base.rev }
    for (const k of EDITABLE) if (next[k] !== base[k]) e[k] = next[k]
    const { [base.id]: _old, ...rest } = a.edits
    save({ ...a, edits: Object.keys(e).length > 1 ? { ...rest, [base.id]: e as unknown as TaskEdit } : rest })
  }
  const part = s.soFar !== undefined && s.loggedHours < s.dayHours
  const edits = Object.keys(a.edits).length, pending = edits + a.adds.length
  const after = total([...now.map((x) => x.t), ...a.adds])
  const errs = [...(a.adds.length ? planErrors(a.adds) : []), ...now.filter((x) => a.edits[x.base.id]).flatMap(({ t, base }) => [!t.title.trim() && `Task ${base.id} needs a title.`, !(t.hours > 0 && t.hours <= 24 && Number.isInteger(t.hours * 2)) && `Use steps of half an hour for task ${base.id}.`].filter((x): x is string => !!x))]
  const ask = (text: string) => { if (!text.trim() || s.thinking) return; setMsg(''); api.dailyRevise(text, s.date).then(() => setErr(''), (e) => setErr(e.message)) }
  return (
    <div className="review">
      <section className="tasks day-done"><div className="scroll">
        <header><Enso logged={s.loggedHours} draft={Math.max(0, after - s.loggedHours)} day={s.dayHours} size={96} />
          <div><h2>{part ? 'Logged so far' : `${dayName(s.date)} is logged`}</h2><p>{s.loggedHours} h in {count(tasks?.length ?? s.logged.length, 'task')}. Something not right? Change it here, or tell Claude.{part ? ' Run it again later today to add the rest.' : s.date === openDays()[0] && ' You can still do that tomorrow.'}</p></div></header>
        {(err || s.error || loadErr) && <p className="note bad" role="alert"><CircleAlert size={16} /><span>{err || s.error || loadErr}</span>{loadErr && <button className="link" onClick={reload}>Try again</button>}</p>}
        <Results s={{ ...s, results: s.results.filter((r) => r.status !== 'created' || r.detail.includes('Stopped at')) }} />
        <NewNotes s={s} disabled={s.thinking} send={ask} />
        {!tasks && !loadErr && <p className="muted" role="status">Reading the tasks from DevOps.</p>}
        {!tasks && loadErr && <ul className="mini">{s.logged.map((t) => <li key={t.id}><b>{t.hours} h</b><span>{t.title}<small>{t.id}</small></span></li>)}</ul>}
        <fieldset disabled={s.thinking}>
          {now.map(({ base, t }) => <TaskCard key={base.id} t={t} patch={(p) => change(base, p)} logged={{ base, changed: !!a.edits[base.id], undo: () => { const { [base.id]: _x, ...rest } = a.edits; save({ ...a, edits: rest }) } }} />)}
          {a.adds.length > 0 && <h3>Not in DevOps yet</h3>}
          {a.adds.map((t, i) => <TaskCard key={`new-${i}`} t={t} patch={(p) => save({ ...a, adds: a.adds.map((x, k) => (k === i ? { ...x, ...p } : x)) })} remove={() => save({ ...a, adds: a.adds.filter((_, k) => k !== i) })} />)}
          {tasks && <button className="btn quiet" onClick={() => save({ ...a, adds: [...a.adds, { parent: null, group: 'Meetings', category: 'Collaboration', hours: 0.5, title: 'Attended ', description: '' }] })}><Plus size={15} />Add a task</button>}
        </fieldset>
        <Week dayHours={cfg.daily.dayHours} phase={`${s.phase} ${s.loggedHours}`} /></div>
        {pending > 0 && <footer className="savebar"><div><b>{[edits && count(edits, 'change'), a.adds.length && count(a.adds.length, 'new task')].filter(Boolean).join(' and ')}</b><small className={errs.length ? 'bad' : ''}>{errs[0] ?? (after === s.loggedHours ? `Your day stays at ${after} h` : `Your day becomes ${after} h`)}</small></div>
          <button className="btn quiet" disabled={s.thinking} onClick={() => save({ ...a, edits: {}, adds: [] })}>Discard</button>
          <Act kind="primary" disabled={s.thinking || errs.length > 0} run={() => api.dailySaveAfter(a.edits, a.adds, s.date)}>Save to DevOps</Act></footer>}
      </section>
      <aside className="side talkside">
        <h3>Tell Claude what to change</h3>
        <div className="chat" aria-live="polite">{!stored.chat.length && <p className="assistant muted">For example: "The BA meeting was 0.5 h, not 1 h", or "I also helped QA for 30 minutes". You check every change before it is saved.</p>}
          {stored.chat.map((c, i) => <p key={i} className={c.role}>{c.text}</p>)}{s.thinking && <p className="assistant pulse">Working on it</p>}<div ref={end} /></div>
        <div className="hints">{FIXES.map(([label, text]) => <button key={label} disabled={s.thinking} onClick={() => start(box, setMsg, text)}>{label}</button>)}</div>
        <form className="say" onSubmit={(e) => { e.preventDefault(); ask(msg) }}>
          <textarea ref={box} rows={2} value={msg} placeholder="The BA meeting was 0.5 h, not 1 h" aria-label="Tell Claude what to change" onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(msg) } }} />
          <button className="btn primary" aria-label="Send" disabled={!msg.trim() || s.thinking}><ArrowUp size={16} /></button>
        </form>
      </aside>
    </div>
  )
}

function Review({ s }: { s: DailyState }) {
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const [plan, save] = useDraft(s.plan, (p) => api.dailyEdit(p, s.date), setErr)
  const end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [s.chat.length, s.thinking])
  const creating = s.phase === 'creating', locked = creating || s.phase === 'drafting' || s.thinking
  const errs = planErrors(plan), notes = plan.length ? [...errs, ...planWarnings(plan, s.loggedHours, s.dayHours, s.soFar)] : []
  const ask = (text = msg) => { const t = text.trim(); if (!t || locked) return; setMsg(''); api.dailyChat(t, s.date).then(() => setErr(''), (e) => setErr(e.message)) }
  const made = total(s.results.filter((r) => r.status === 'created').map((r) => ({ hours: plan.find((t) => t.title === r.title)?.hours ?? 0 })))
  return (
    <div className="review">
      <section className="tasks">
        <h2>{creating ? 'Logging your day' : plan.length ? `Here is what you did ${s.soFar === undefined ? '' : 'so far '}${openDays().indexOf(s.date) > 1 ? 'on ' : ''}${inText(s.date)}` : 'What did you work on?'}</h2>
        {(s.error || err) && <p className="note bad" role="alert"><CircleAlert size={16} />{err || s.error}</p>}
        {s.date !== openDays()[0] && <p className="muted latenote">DevOps always shows the day a task was created, so there it says today. Zen Strike counts these hours for {inText(s.date)}.</p>}
        <Results s={s} />
        {!creating && <NewNotes s={s} disabled={locked} send={ask} />}
        <fieldset disabled={locked}>
          {plan.map((t, i) => <TaskCard key={i} t={t} patch={(p) => save(plan.map((x, k) => (k === i ? { ...x, ...p } : x)))} remove={() => save(plan.filter((_, k) => k !== i))} />)}
          <button className="btn quiet" onClick={() => save([...plan, { parent: null, group: 'Meetings', category: 'Collaboration', hours: 0.5, title: 'Attended ', description: '' }])}><Plus size={15} />Add a task</button>
        </fieldset>
        {s.logged.length > 0 && <details><summary>{s.logged.length} already in DevOps for {inText(s.date)} ({s.loggedHours} h)</summary><ul className="mini">{s.logged.map((t) => <li key={t.id}><b>{t.hours} h</b><span>{t.title}<small>{t.id}</small></span></li>)}</ul><button className="link" disabled={locked} onClick={() => void api.dailyOpen(s.date).catch((e) => setErr(e.message))}>Change these instead of adding more</button></details>}
      </section>
      <aside className="side">
        <div className="go">
          <Enso logged={s.loggedHours} draft={creating ? Math.max(0, total(plan) - made) : total(plan)} day={s.dayHours} size={124} />
          <Act kind="primary" run={() => api.dailyApprove(plan, s.date)} disabled={locked || errs.length > 0}>{creating ? `Creating ${Math.min(s.results.length + 1, plan.length)} of ${plan.length}` : !plan.length ? 'Nothing to log yet' : `Yes, log ${plan.length === 1 ? 'this task' : `these ${plan.length || ''} tasks`}`}</Act>
          {notes.slice(0, 2).map((w) => <p key={w} className="warn">{w}</p>)}
          <label className="inline" title={s.soFar === undefined ? undefined : 'Counted from the start of your day in Settings. Change it if you began later or took a break.'}>{s.soFar === undefined ? 'Day total' : 'Worked so far'} <input type="number" min={0.5} max={24} step={0.5} disabled={locked} key={s.soFar ?? s.dayHours} defaultValue={s.soFar ?? s.dayHours} onBlur={(e) => { const v = Number(e.target.value); if (v !== (s.soFar ?? s.dayHours)) api.dailyHours(v, s.date).then(() => setErr(''), (x) => setErr(x.message)) }} /> h</label>
        </div>
        <div className="chat" aria-live="polite">{s.chat.map((c, i) => <p key={i} className={c.role}>{c.text}</p>)}{s.thinking && <p className="assistant pulse">Updating your tasks</p>}<div ref={end} /></div>
        <div className="hints">{HINTS.map(([label, text]) => <button key={label} disabled={locked} onClick={() => start(box, setMsg, text)}>{label}</button>)}</div>
        <form className="say" onSubmit={(e) => { e.preventDefault(); ask() }}>
          <textarea ref={box} rows={2} value={msg} placeholder="Tell Claude what it missed" aria-label="Tell Claude what to change" onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }} />
          <button className="btn primary" aria-label="Send" disabled={!msg.trim() || locked}><ArrowUp size={16} /></button>
        </form>
      </aside>
    </div>
  )
}

const Results = ({ s }: { s: DailyState }) => s.results.length ? <ul className="results">{s.results.map((r, i) => <li key={i} className={r.status}>{r.status === 'failed' ? <CircleAlert size={16} /> : <CircleCheck size={16} />}<span><b>{r.id ? `${r.id} ` : ''}{r.title}</b><small>{r.status === 'skipped' ? 'Skipped. ' : r.status === 'failed' ? 'Not created. ' : ''}{r.detail}</small></span></li>)}</ul> : null

let wanted: string | null = null
/** Lets another page open the daily log on a certain day. */
export const openDay = (day: string) => { wanted = day }

export function DailyPage({ go }: { go: (p: Page) => void }) {
  useNow()
  const [pick, setPick] = useState<string | null>(() => { const w = wanted; wanted = null; return w })
  const days = openDays(), day = pick && days.includes(pick) ? pick : days[0]
  // The tray, the shortcut and the end-of-day card always mean today.
  useEvent('goto', (p: Page) => { if (p === 'daily') setPick(null) })
  return <DayView key={day} day={day} pick={(d) => setPick(d === days[0] ? null : d)} go={go} />
}

function DayView({ day, pick, go }: { day: string; pick: (d: string) => void; go: (p: Page) => void }) {
  const [s] = useData(() => api.daily(day), 'daily')
  const [next] = useData(api.dailyNext, 'daily')
  const [cfg] = useData(api.getSettings, 'settings')
  const today = day === openDays()[0]
  const [look, setLook] = useState<'reading' | 'done' | string>(today ? 'done' : 'reading')
  const d = cfg?.settings.daily, ready = !!(cfg?.hasPat && d?.url && d.project && d.workspace)
  const idle = s?.phase === 'idle'
  const read = () => { setLook('reading'); api.dailyOpen(day).then(() => setLook('done'), (e) => setLook(e.message)) }
  // A past day opens on what DevOps already has, also when it was logged somewhere else.
  useEffect(() => { if (ready && !today) { if (idle) read(); else if (s) setLook('done') } }, [ready, today, !s])
  if (!s || !cfg || !d || next === undefined) return null
  const working = ['gathering', 'drafting', 'creating'].includes(s.phase)
  const ring = <Enso logged={s.loggedHours} draft={0} day={s.dayHours} size={168} />
  return (
    <div className={`auto ${s.phase === 'done' ? 'finished' : ''}`}>
      <Console cfg={cfg.settings} packaged={cfg.packaged} calendar={cfg.hasCalendar} ready={ready} next={next} working={working && today}
        run={(!idle || today) && <Act kind={idle ? 'primary' : ''} run={() => api.dailyDraft(day)} disabled={working || s.thinking}><Play size={15} />{idle ? 'Run now' : 'Run again'}</Act>}>
        <DaySwitch day={day} pick={pick} s={s} runs={d.days} /></Console>
      {s.phase !== 'done' && (today || !idle) && <Flow s={s} />}
      {!ready ? <div className="stage"><Rest ring={ring} title="Your day, logged for you">
        <p>Every evening Zen Strike turns your work into DevOps tasks. It needs three things first.</p>
        <ul className="ready">{([['DevOps address and project', d.url && d.project], ['Personal access token', cfg.hasPat], ['Main workspace folder', d.workspace]] as const).map(([label, ok]) => <li key={label} className={ok ? 'ok' : ''}>{ok ? <CircleCheck size={18} aria-label="Done" /> : <Circle size={18} aria-label="Missing" />}{label}</li>)}</ul>
        <button className="btn primary" onClick={() => go('settings')}>Finish setup</button></Rest></div>
        : s.phase === 'ready' || s.phase === 'creating' ? <Review s={s} />
        : s.phase === 'done' ? <LoggedDay s={s} cfg={cfg.settings} />
        : <div className="stage">
          {idle && today && <Rest ring={ring} title={d.enabled ? 'Keep working. I will handle the log.' : 'Log today in one press, or switch on the automation.'}>
            <p>At the set time a card appears with your drafted tasks. Say yes and they are created in DevOps. Nothing is sent without your yes.</p><Already day={day} /></Rest>}
          {idle && !today && <Rest ring={ring} title={look === 'reading' ? `Looking at ${inText(day)}` : look === 'done' ? `Nothing is logged for ${inText(day)}` : 'DevOps could not be read'}>
            {look === 'reading' ? <p role="status">Reading what is already in DevOps.</p> : look === 'done' ? <><p>Claude can still draft it from that day's chats, commits and notes. You check everything before it goes to DevOps.</p><Act kind="primary" run={() => api.dailyDraft(day)}><Play size={15} />Draft {inText(day)}</Act></>
              : <><p className="bad" role="alert">{look}</p><button className="btn primary" onClick={read}>Try again</button></>}</Rest>}
          {(s.phase === 'gathering' || s.phase === 'drafting') && <Rest ring={<div className="enso spin-soft" style={{ width: 168, height: 168 }}><svg viewBox="0 0 120 120" fill="none" strokeLinecap="round" aria-hidden="true"><circle cx="60" cy="60" r="52" stroke="var(--line)" strokeWidth="3" /><circle cx="60" cy="60" r="52" stroke="var(--accent)" strokeWidth="8" strokeDasharray="150 327" /></svg></div>} title={s.phase === 'gathering' ? `Looking back over ${today ? 'your day' : inText(day)}` : 'Claude is writing your tasks'}>
            <p role="status">{s.phase === 'gathering' ? 'Reading the notes, Claude chats, commits, work log and DevOps items of that day.' : `Found ${count(s.sources.prompts, 'chat message')}, ${count(s.sources.commits, 'commit')} and ${count(s.sources.stories, 'work item')}. This usually takes under a minute.`} You can keep working.</p></Rest>}
          {s.phase === 'error' && <Rest ring={ring} title="The run stopped"><p className="bad" role="alert">{s.error}</p><div className="row"><Act kind="primary" run={() => api.dailyDraft(day)}>Try again</Act><button className="btn" onClick={() => go('settings')}>Open Settings</button></div></Rest>}
          {idle && <Notes keys={cfg.settings.shortcuts.note} day={day} />}
          {s.phase !== 'gathering' && s.phase !== 'drafting' && <Week dayHours={d.dayHours} phase={s.phase} />}
        </div>}
    </div>
  )
}

/** Tasks that were made by hand or in another tool can be changed here too. */
function Already({ day }: { day: string }) {
  const [recent] = useData(api.dailyRecent), t = recent?.find((x) => x.day === day)
  return t?.tasks ? <Act run={() => api.dailyOpen(day)}>Change the {count(t.tasks, 'task')} already logged</Act> : null
}
