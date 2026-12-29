import { createContext, useContext, useState, type ButtonHTMLAttributes, type ReactNode, useEffect } from 'react'
import { LoaderCircle } from 'lucide-react'

export const Toast = createContext<(text: string, bad?: boolean) => void>(() => {})

/** A button that shows progress and reports failures, so no action can fail silently. */
export function Act({ run, done, kind = '', children, disabled, ...rest }: { run: () => unknown; done?: string; kind?: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  const toast = useContext(Toast)
  const [busy, setBusy] = useState(false)
  return (
    <button {...rest} className={`btn ${kind}`} disabled={disabled || busy} aria-busy={busy} onClick={async () => {
      setBusy(true)
      try { await run(); if (done) toast(done) } catch (e) { toast((e as Error).message, true) } finally { setBusy(false) }
    }}>{busy && <LoaderCircle size={15} className="spin" />}{children}</button>
  )
}

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" fill="none" strokeLinecap="round">
      <path d="M45 14.5A23 23 0 1 0 54.6 36" stroke="currentColor" strokeWidth="6.5" />
      <path d="M57 7 21 45" stroke="var(--accent)" strokeWidth="7" />
    </svg>
  )
}

const RING = 'M45 14.5A23 23 0 1 0 54.6 36', CUT = 'M57 7 21 45'
export const Backdrop = () => <div className="backdrop" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeWidth="5"><path d={RING} /><path d={CUT} /></svg></div>

/** Plays once when the window opens. Any click or key skips it. */
export function Splash({ done }: { done: () => void }) {
  useEffect(() => {
    const t = setTimeout(done, 2300)
    window.addEventListener('keydown', done)
    return () => { clearTimeout(t); window.removeEventListener('keydown', done) }
  }, [done])
  return <div className="splash" aria-hidden="true" onPointerDown={done}><i /><svg viewBox="0 0 64 64" fill="none" strokeLinecap="round"><path className="ring" pathLength={1} d={RING} /><path className="cut" pathLength={1} d={CUT} /></svg></div>
}

/** The day as an enso: the circle closes when every hour is accounted for. */
export function Enso({ logged, draft, day, size = 132 }: { logged: number; draft: number; day: number; size?: number }) {
  const r = 52, c = 2 * Math.PI * r, part = (h: number) => Math.min(1, Math.max(0, h / (day || 1))) * c
  const over = logged + draft > day + 0.01
  return (
    <div className="enso" style={{ width: size, height: size }} role="img" aria-label={`${logged} hours logged, ${draft} hours drafted, of ${day}`}>
      <svg viewBox="0 0 120 120" fill="none" strokeLinecap="round">
        <circle cx="60" cy="60" r={r} stroke="var(--line)" strokeWidth="3" />
        {logged + draft > 0 && <circle className="arc" cx="60" cy="60" r={r} stroke={over ? 'var(--warn)' : 'var(--accent)'} strokeWidth="8" strokeDasharray={`${part(logged + draft)} ${c}`} transform="rotate(-60 60 60)" />}
        {logged > 0 && <circle className="arc" cx="60" cy="60" r={r} stroke="var(--text)" strokeWidth="8" strokeDasharray={`${part(logged)} ${c}`} transform="rotate(-60 60 60)" />}
      </svg>
      <div><b>{Math.round((logged + draft) * 100) / 100}</b><span>of {day} h</span></div>
    </div>
  )
}

/** A shortcut drawn as keys. "Ctrl+J, U" is two steps. */
export const Keys = ({ value }: { value: string }) => <span className="combo">{value.split(',').map((s, i) => <span key={i}>{i > 0 && <em>then</em>}{s.trim().split('+').map((k) => <kbd key={k}>{k}</kbd>)}</span>)}</span>

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3><div>{children}</div></div>

export const Head = ({ title, children, sub }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <header className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="row">{children}</div></header>
)

export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)

export const Check = ({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>
)

export const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(n ? 1 : 0, Math.round(n / 1e3))} KB`)
export const ago = (t: number) => {
  const d = (Date.now() - t) / 864e5
  return d < 1 && new Date(t).getDate() === new Date().getDate() ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d < 2 ? 'Yesterday' : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined })
}
