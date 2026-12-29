export type BuildState = 'passed' | 'failed' | 'running' | 'none'
export interface RadarPr {
  id: number; title: string; repo: string; author: string; created: string; target: string; url: string
  draft: boolean; conflicts: boolean; required: boolean
  approvals: number; changesFrom: string[]; comments: number; ai: number; build: BuildState
}
export interface RadarBuild { id: number; name: string; branch: string; finished: string; url: string }
export interface Radar { updated: number; loading: boolean; review: RadarPr[]; mine: RadarPr[]; builds: RadarBuild[]; error?: string; buildError?: string }

/** The one thing to do next on your own pull request, worst first. */
export function nextStep(p: RadarPr): { text: string; tone: 'bad' | 'warn' | 'ok' | 'muted' } {
  if (p.conflicts) return { text: 'Fix merge conflicts', tone: 'bad' }
  if (p.build === 'failed') return { text: 'Build failed', tone: 'bad' }
  if (p.changesFrom.length) return { text: `Changes wanted by ${p.changesFrom.join(', ')}`, tone: 'warn' }
  if (p.ai) return { text: 'AI reviewer found problems', tone: 'warn' }
  if (p.comments) return { text: `${p.comments} open ${p.comments === 1 ? 'comment' : 'comments'}`, tone: 'warn' }
  if (p.draft) return { text: 'Draft', tone: 'muted' }
  if (p.build === 'running') return { text: 'Build running', tone: 'muted' }
  if (p.approvals) return { text: `Approved by ${p.approvals}`, tone: 'ok' }
  return { text: 'Waiting for review', tone: 'muted' }
}
export const needsMe = (r: Radar) => r.review.length + r.mine.filter((p) => ['bad', 'warn'].includes(nextStep(p).tone)).length + r.builds.length

export interface Alert { key: string; title: string; body: string }
export function alertsOf(r: Radar): Alert[] {
  const out: Alert[] = r.review.map((p) => ({ key: `pr:review:${p.id}`, title: `${p.author} needs your review`, body: `${p.repo}: ${p.title}` }))
  for (const p of r.mine) {
    const body = `${p.repo}: ${p.title}`
    if (p.conflicts) out.push({ key: `pr:conflict:${p.id}`, title: 'Your pull request has conflicts', body })
    if (p.changesFrom.length) out.push({ key: `pr:changes:${p.id}:${p.changesFrom.join()}`, title: `Changes wanted by ${p.changesFrom.join(', ')}`, body })
    if (p.ai) out.push({ key: `pr:ai:${p.id}`, title: 'The AI reviewer found problems', body: `${body}. Open to fix them with Claude.` })
    if (p.build === 'failed') out.push({ key: `build:pr:${p.id}`, title: 'Your pull request build failed', body })
  }
  for (const b of r.builds) out.push({ key: `build:${b.id}`, title: `${b.name} failed`, body: b.branch })
  return out
}

/** Which alerts are new. The first look is silent, and a failed build check never makes old failures look new. */
export function fresh(r: Radar, seen: string[] | undefined): { alerts: Alert[]; seen: string[] } {
  const now = alertsOf(r), old = new Set(seen)
  const kept = r.buildError ? [...old].filter((k) => k.startsWith('build:')) : []
  return { alerts: seen ? now.filter((a) => !old.has(a.key)) : [], seen: [...new Set([...kept, ...now.map((a) => a.key)])] }
}

interface RawBuild { id: number; status?: string; result?: string; sourceBranch?: string; definition?: { id: number; name: string } }
/** Newest build of each pipeline and branch, ignoring cancelled ones. Input is newest first. */
export function latest<T extends RawBuild>(builds: T[]): T[] {
  const m = new Map<string, T>()
  for (const b of builds) {
    const k = `${b.definition?.id}|${b.sourceBranch}`
    if (b.result !== 'canceled' && !m.has(k)) m.set(k, b)
  }
  return [...m.values()]
}
export function buildState(builds: RawBuild[]): BuildState {
  const l = latest(builds)
  if (l.some((b) => b.result === 'failed' || b.result === 'partiallySucceeded')) return 'failed'
  if (l.some((b) => b.status !== 'completed')) return 'running'
  return l.length ? 'passed' : 'none'
}
