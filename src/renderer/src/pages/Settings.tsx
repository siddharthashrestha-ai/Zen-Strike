import { useContext, useEffect, useRef, useState } from 'react'
import type { Settings, Shortcuts } from '../../../shared/types'
import { api, useData } from '../api'
import { Act, Check, Field, Head, Toast } from '../ui'
import { TimePicker } from '../TimePicker'
import { Setup } from './Setup'

const MODS = ['Control', 'Alt', 'Shift', 'Meta']
function keyName(e: React.KeyboardEvent): string | null {
  if (MODS.includes(e.key)) return null
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3)
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5)
  if (/^F\d{1,2}$/.test(e.key)) return e.key
  return ({ ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Insert: 'Insert', Home: 'Home', End: 'End' } as Record<string, string>)[e.key] ?? null
}

/** Records one step, or two when a second key follows quickly: Ctrl+J then U becomes "Ctrl+J, U". */
function Recorder({ label, value, bad, onChange }: { label: string; value: string; bad?: string; onChange: (v: string) => void }) {
  const [rec, setRec] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const first = useRef('')
  const stop = (v?: string) => { clearTimeout(timer.current); first.current = ''; setRec(null); void api.suspendKeys(false).then(() => { if (v !== undefined) onChange(v) }) }
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div className="shortcut"><span>{label}{bad && <small className="bad">{bad}</small>}</span>
      <button className={`btn mono ${rec !== null ? 'rec' : ''}`} onClick={() => { if (rec === null) { void api.suspendKeys(true); setRec('') } }} onBlur={() => rec !== null && stop()} onKeyDown={(e) => {
        if (rec === null) return
        e.preventDefault()
        if (e.key === 'Escape') return stop()
        const k = keyName(e)
        if (!k || e.repeat) return
        if (first.current) return stop(`${first.current}, ${k}`)
        const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean)
        if (!mods.length) return
        first.current = [...mods, k].join('+')
        setRec(first.current)
        timer.current = setTimeout(() => stop(first.current), 1500)
      }}>{rec === null ? value || 'Not set' : rec ? `${rec}, second key?` : 'Press keys'}</button>
      <button className="link" disabled={!value} onClick={() => onChange('')}>Clear</button></div>
  )
}

export function SettingsPage() {
  const toast = useContext(Toast)
  const [d, reload] = useData(api.getSettings, 'settings')
  const [up] = useData(api.update, 'update')
  const [old, reloadOld] = useData(api.legacy)
  const [f, setF] = useState<Settings>()
  const [pat, setPat] = useState('')
  const [link, setLink] = useState('')
  useEffect(() => { if (d) setF(d.settings) }, [d])
  if (!d || !f) return null
  const save = (next: Settings) => { setF(next); api.saveSettings(next).then(reload, (e) => toast(e.message, true)) }
  const day = (p: Partial<Settings['daily']>) => setF({ ...f, daily: { ...f.daily, ...p } })
  const daySave = (p: Partial<Settings['daily']> = {}) => save({ ...f, daily: { ...f.daily, ...p } })
  const keys: [keyof Shortcuts, string][] = [['format', 'Format selected JSON'], ['unescape', 'Unescape selected JSON'], ['note', "Write a note for today's log"], ['todo', 'Quick to-do'], ['open', 'Show or hide Zen Strike']]
  return (
    <div className="narrow settings">
      <Head title="Settings" />
      {old && (old.canImport && !d.hasPat || old.scheduled) && <section className="note stack">
        {old.canImport && !d.hasPat && <div className="row between"><div><b>Bring over your daily-devops-tasks setup</b><p>Copies its address, workspace, time and token. The token is stored encrypted for your Windows account.</p></div><Act kind="primary" done="Imported." run={async () => { await api.importLegacy(); reload(); reloadOld() }}>Import</Act></div>}
        {old.scheduled && <div className="row between"><div><b>The old terminal reminder is still on</b><p>Turn it off once Zen Strike works for you, so you are not asked twice. Your skill stays installed.</p></div><Act done="The old reminder is off." run={async () => { await api.disableLegacy(); reloadOld() }}>Turn off</Act></div>}
      </section>}

      <section><h2>This computer</h2><p className="muted">What Zen Strike uses, checked on this computer.</p><Setup /></section>

      <section><h2>DevOps</h2>
        <Field label="Main workspace folder"><div className="row"><input className="grow mono" value={f.daily.workspace} onChange={(e) => day({ workspace: e.target.value })} onBlur={() => daySave()} /><button className="btn" onClick={async () => { const p = await api.pickFolder(); if (p) daySave({ workspace: p }) }}>Browse</button></div></Field>
        <div className="form2"><Field label="DevOps address"><input className="mono" value={f.daily.url} placeholder="https://devops.example.com/Collection" onChange={(e) => day({ url: e.target.value })} onBlur={() => daySave()} /></Field>
          <Field label="Project"><input value={f.daily.project} onChange={(e) => day({ project: e.target.value })} onBlur={() => daySave()} /></Field></div>
        <Field label="Personal access token" hint={d.hasPat ? 'A token is saved. Enter a new one to replace it.' : 'Scopes: Work Items (Read & write). For the PR Radar, also Build (Read) and Code (Read), or Code (Read & write) to let it update pull request text.'}><div className="row"><input className="grow" type="password" autoComplete="off" value={pat} onChange={(e) => setPat(e.target.value)} />
          <Act disabled={!pat.trim()} done="Token saved." run={async () => { await api.savePat(pat); setPat(''); reload() }}>Save token</Act></div></Field>
        <div className="row"><Act disabled={!d.hasPat} run={async () => toast(`Connected as ${await api.testDevOps()}.`)}>Test connection</Act>{d.hasPat && <Act kind="quiet" done="Token removed." run={async () => { await api.savePat(''); reload() }}>Remove token</Act>}</div>
      </section>

      <section><h2>Calendar</h2><p className="muted">Drafts a task for each meeting that has ended, so you can review it with the rest. Cancelled, private, all-day and free entries are left out.</p>
        <Field label="Private calendar link" hint={d.hasCalendar ? 'A link is saved, encrypted for your Windows account. Paste a new one to replace it.' : 'In Outlook on the web: Settings, Calendar, Shared calendars, Publish a calendar. Choose all details and copy the ICS link. Anyone with this link can see that calendar.'}><div className="row"><input className="grow" type="password" autoComplete="off" value={link} onChange={(e) => setLink(e.target.value)} />
          <Act disabled={!link.trim()} run={async () => { const n = await api.saveCalendar(link); setLink(''); reload(); toast(`Calendar connected. It has ${n} ${n === 1 ? 'meeting' : 'meetings'} today.`) }}>Save link</Act></div></Field>
        <Check label="Let Claude see my meeting titles" hint="Off: only the total hours go to Claude. Once a meeting is logged in DevOps, its title is treated like any other task." value={f.daily.shareMeetings} onChange={(v) => daySave({ shareMeetings: v })} />
        {d.hasCalendar && <div className="row"><Act kind="quiet" done="Calendar link removed." run={async () => { await api.saveCalendar(''); reload() }}>Remove link</Act></div>}
      </section>

      <section><h2>End-of-day card</h2>
        <Check label="Show my drafted tasks every day" hint="You approve them before anything goes to DevOps." value={f.daily.enabled} onChange={(v) => daySave({ enabled: v })} />
        <div className="row wrap"><span className="inline">At <TimePicker label="Card time" value={f.daily.time} onChange={(time) => daySave({ time })} /></span>
          <label className="inline">for a <input type="number" min={0.5} max={24} step={0.5} value={f.daily.dayHours} onChange={(e) => day({ dayHours: Number(e.target.value) })} onBlur={() => daySave()} /> hour day</label>
          <span className="inline">starting at <TimePicker label="Start of my day" value={f.daily.startTime} onChange={(startTime) => daySave({ startTime })} /></span>
          <label className="inline">up to <input type="number" min={1} max={600} value={f.daily.windowMinutes} onChange={(e) => day({ windowMinutes: Math.max(1, Number(e.target.value)) })} onBlur={() => daySave()} /> minutes late</label></div>
        <div className="days" role="group" aria-label="Days">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((n, i) => <button key={n} aria-pressed={f.daily.days.includes(i)} onClick={() => daySave({ days: f.daily.days.includes(i) ? f.daily.days.filter((x) => x !== i) : [...f.daily.days, i] })}>{n}</button>)}</div>
      </section>

      <section><h2>PR Radar</h2>
        <Check label="Watch my pull requests and builds" value={f.radar.enabled} onChange={(v) => save({ ...f, radar: { ...f.radar, enabled: v } })} />
        <Check label="Notify me about anything new" value={f.radar.notify} onChange={(v) => save({ ...f, radar: { ...f.radar, notify: v } })} />
        <label className="inline">Check every <input type="number" min={2} max={240} value={f.radar.minutes} onChange={(e) => setF({ ...f, radar: { ...f.radar, minutes: Number(e.target.value) } })} onBlur={() => save(f)} /> minutes</label>
      </section>

      <section><h2>Shortcuts</h2><p className="muted">These work in every app. For a two-step shortcut, press the first keys and then a second key, such as Ctrl+J then U.</p>
        {keys.map(([k, label]) => <Recorder key={k} label={label} value={f.shortcuts[k]} bad={d.hotkeys.find((h) => h.action === k && !h.ok)?.reason} onChange={(v) => save({ ...f, shortcuts: { ...f.shortcuts, [k]: v } })} />)}
      </section>

      <section><h2>When Windows starts</h2>
        <Check label="Open Zen Strike in the tray" hint={d.packaged ? undefined : 'Works in the installed app, not in a development run.'} value={f.openAtLogin} onChange={(v) => save({ ...f, openAtLogin: v })} />
        <Check label="Start my Launchpad steps" hint="You get a 10 second countdown to cancel." value={f.runLaunchAtLogin} onChange={(v) => save({ ...f, runLaunchAtLogin: v })} />
      </section>

      <section><h2>Claude</h2><p className="muted">Uses your own Claude Code login. Today's work text is sent to Claude when you draft or chat.</p>
        <div className="form2"><Field label="Model"><select value={f.model} onChange={(e) => save({ ...f, model: e.target.value as Settings['model'] })}><option value="haiku">Haiku, fastest</option><option value="sonnet">Sonnet, balanced</option><option value="opus">Opus, most capable</option></select></Field>
          <Field label="Path to claude.exe (optional)" hint="Leave this empty. Zen Strike finds Claude by itself."><div className="row"><input className="grow mono" value={f.claudePath} placeholder="Found automatically" onChange={(e) => setF({ ...f, claudePath: e.target.value })} onBlur={() => save(f)} /><button className="btn" onClick={async () => { const p = await api.pickProgram(); if (p) save({ ...f, claudePath: p }) }}>Browse</button></div></Field></div>
        <Act run={async () => toast(`Found ${await api.testClaude()}`)}>Check Claude</Act>
      </section>

      <section><h2>Appearance</h2>
        <div className="pick2"><span>Style</span><div className="days" role="group" aria-label="Style">{(['glass', 'solid'] as const).map((t) => <button key={t} aria-pressed={f.look === t} onClick={() => save({ ...f, look: t })}>{t === 'glass' ? 'Glass' : 'Solid'}</button>)}</div>
          <span>Theme</span><div className="days" role="group" aria-label="Theme">{(['dark', 'light', 'system'] as const).map((t) => <button key={t} aria-pressed={f.theme === t} onClick={() => save({ ...f, theme: t })}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div></div>
        <Check label="Play the logo animation when Zen Strike opens" value={f.opening} onChange={(v) => save({ ...f, opening: v })} />
      </section>
      <section><h2>Updates</h2><p className="muted">You have version {d.version}. {up?.supported ? up.next ? `Version ${up.next.version} is ready. Use the Update button above Settings.` : 'An Update button appears above Settings when a newer version is published.' : 'Updates work in the installed app only.'}</p>
        <p className="muted">New versions come from {up?.source || 'the official releases'}.</p>
        <Field label="Update folder instead (optional)" hint="Leave this empty for the official releases. Use only a folder you trust, because its installer runs on this computer."><div className="row"><input className="grow mono" value={f.updateFolder} placeholder="Not used" onChange={(e) => setF({ ...f, updateFolder: e.target.value })} onBlur={() => save(f)} /><button className="btn" onClick={async () => { const p = await api.pickFolder(); if (p) save({ ...f, updateFolder: p }) }}>Browse</button></div></Field>
        <Act disabled={!up?.supported} run={async () => { const r = await api.updateCheck(); toast(r.next ? `Version ${r.next.version} is ready.` : 'You have the newest version.') }}>Check now</Act>
      </section>
    </div>
  )
}
