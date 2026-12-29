import { useId, useRef, useState, type ReactNode } from 'react'
import { Clock } from 'lucide-react'
import { minutesOf, parseTime, timeOf } from '../../shared/schedule'

const twelve = !!new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hour12
const show = (m: number) => new Date(2000, 0, 1, 0, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const HOURS = twelve ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : Array.from({ length: 24 }, (_, i) => i)

/** Pick a time by clicking, or type it any way you like: 5:50 pm, 17:50, 1750. Closing keeps it, Escape does not. */
export function TimePicker({ label, value, onChange, children }: { children?: ReactNode; label: string; value: string; onChange: (v: string) => void }) {
  const id = useId(), pop = useRef<HTMLDivElement>(null), cancelled = useRef(false), sure = useRef(false)
  const [m, setM] = useState(() => minutesOf(value) ?? 0), [typed, setTyped] = useState('')
  const h = Math.floor(m / 60), min = m % 60, bad = !!typed && !parseTime(typed)
  const pick = (next: number) => { setM(next); setTyped(show(next)) }
  // Setting the same time again counts too; only closing it does not.
  const done = () => { sure.current = true; pop.current!.hidePopover() }
  return <>
    <button type="button" className="btn time" popoverTarget={id} aria-label={label}><Clock size={15} />{show(minutesOf(value) ?? 0)}</button>
    <div ref={pop} id={id} popover="auto" role="dialog" aria-label={label} className="clock" onKeyDown={(e) => { if (e.key === 'Escape') cancelled.current = true }}
      onToggle={(e) => {
        if (e.newState === 'open') { cancelled.current = false; sure.current = false; const v = minutesOf(value) ?? 0; pick(v); pop.current!.querySelector('input')!.select() }
        else if (!cancelled.current && (sure.current || timeOf(m) !== value)) onChange(timeOf(m))
      }}>
      <input autoFocus aria-label={`${label}, typed`} aria-invalid={bad} value={typed} onChange={(e) => { setTyped(e.target.value); const v = parseTime(e.target.value); if (v) setM(minutesOf(v)!) }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!bad) done() } }} />
      {bad && <small className="bad">Try 5:50 PM or 17:50</small>}
      <small>Hour</small>
      <div className="cells" role="group" aria-label="Hour">{HOURS.map((x) => { const v = twelve ? (x % 12) + (h >= 12 ? 12 : 0) : x; return <button type="button" key={x} aria-pressed={v === h} onClick={() => pick(v * 60 + min)}>{x}</button> })}</div>
      <small>Minute</small>
      <div className="cells" role="group" aria-label="Minute">{Array.from({ length: 12 }, (_, i) => i * 5).map((x) => <button type="button" key={x} aria-pressed={x === min} onClick={() => pick(h * 60 + x)}>{String(x).padStart(2, '0')}</button>)}</div>
      {children}
      <footer>{twelve && <div className="days" role="group" aria-label="Half of the day">{['AM', 'PM'].map((x, i) => <button type="button" key={x} aria-pressed={(h >= 12) === !!i} onClick={() => pick((h % 12 + i * 12) * 60 + min)}>{x}</button>)}</div>}
        <button type="button" className="btn primary" disabled={bad} onClick={done}>Set time</button></footer>
    </div>
  </>
}
