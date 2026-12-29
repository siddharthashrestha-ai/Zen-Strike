import { ExternalLink, RefreshCw, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { nextStep, type RadarPr } from '../../../shared/radar'
import { api, useData } from '../api'
import type { Page } from '../main'
import { FixPage } from './Fix'
import { Act, ago, Empty, Head } from '../ui'

const age = (iso: string) => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d < 1 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago` }
const Row = ({ title, url, meta, state, tone, action }: { action?: ReactNode; title: string; url: string; meta: string; state: string; tone: string }) => (
  <li><button className="open" onClick={() => void api.openDevOps(url)}><span><b>{title}</b><small>{meta}</small></span><em className={tone}>{state}</em><ExternalLink size={15} aria-label="Opens in your browser" /></button>{action}</li>)

const Section = ({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) => (
  <section><h2>{title}{count > 0 && <span>{count}</span>}</h2>{count ? <ul>{children}</ul> : <p className="muted">{empty}</p>}</section>)

export function RadarPage({ go }: { go: (p: Page) => void }) {
  const [r] = useData(api.radar, 'radar')
  const [cfg] = useData(api.getSettings, 'settings')
  const [fixes] = useData(api.fixes, 'fix')
  const [fixing, setFixing] = useState(0)
  if (!r || !cfg) return null
  if (fixing) return <FixPage key={fixing} id={fixing} back={() => setFixing(0)} />
  const meta = (p: RadarPr) => `${p.repo} #${p.id} into ${p.target}, opened ${age(p.created)}`
  if (!cfg.hasPat || !cfg.settings.daily.url) return <Empty title="Connect DevOps first"><p>The radar uses the same address and token as your daily log.</p><button className="btn primary" onClick={() => go('settings')}>Open Settings</button></Empty>
  return (
    <div className="radar">
      <Head title="PR Radar" sub={r.updated ? `Checked ${ago(r.updated)}${cfg.settings.radar.enabled ? `, again every ${cfg.settings.radar.minutes} min` : ''}` : undefined}>
        <Act run={api.radarRefresh} disabled={r.loading}><RefreshCw size={15} className={r.loading ? 'spin' : ''} />{r.loading ? 'Checking' : 'Check now'}</Act>
      </Head>
      {r.error && <p className="note bad" role="alert">{r.error}</p>}
      {!r.updated ? !r.error && (r.loading ? <p className="muted pulse">Reading your pull requests</p> : <Empty title="Nothing checked yet">Press Check now to look for reviews and builds.</Empty>) : <>
        <Section title="Waiting for your review" count={r.review.length} empty="Nobody is waiting on you.">{r.review.map((p) => <Row key={p.id} title={p.title} url={p.url} meta={`${p.author}, ${meta(p)}`} state={p.required ? 'Required' : 'Optional'} tone={p.required ? 'warn' : 'muted'} />)}</Section>
        <Section title="Your pull requests" count={r.mine.length} empty="You have no open pull requests.">{r.mine.map((p) => { const n = nextStep(p), has = fixes?.find((f) => f.id === p.id); return <Row key={p.id} title={p.title} url={p.url} meta={meta(p)} state={n.text} tone={n.tone} action={(p.ai > 0 || has) && <Act run={() => { void api.fixOpen(p.id).catch(() => {}); setFixing(p.id) }}><Sparkles size={15} className={has?.working ? 'pulse' : ''} />{has?.working ? 'Claude is working' : has ? 'Open fixes' : 'Fix with Claude'}</Act>} /> })}</Section>
        {r.buildError ? <section><h2>Your failed builds</h2><p className="note bad">{r.buildError}</p></section>
          : <Section title="Your failed builds" count={r.builds.length} empty="No failed builds in the last 3 days.">{r.builds.map((b) => <Row key={b.id} title={b.name} url={b.url} meta={`${b.branch}, ${age(b.finished)}`} state="Failed" tone="bad" />)}</Section>}
      </>}
    </div>
  )
}
