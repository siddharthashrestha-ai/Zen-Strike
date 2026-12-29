export interface Edit { file: string; search: string; replace: string }
export interface Fix {
  id: string
  /** code: file edits. pr: title and description. disagree: the finding looks wrong. manual: needs the developer. */
  kind: 'code' | 'pr' | 'disagree' | 'manual'
  finding: string
  severity: string
  explanation: string
  edits: (Edit & { line?: number })[]
  title?: string
  description?: string
  /** Why this fix cannot be applied, or what to double-check. */
  problem?: string
  warning?: string
  applied?: string
}
export interface FixState {
  phase: 'idle' | 'loading' | 'thinking' | 'ready' | 'applying' | 'error'
  version: number
  pr?: { id: number; title: string; description: string; repo: string; branch: string; target: string; url: string }
  local?: { dir: string; onBranch: boolean }
  fixes: Fix[]
  chat: { role: 'user' | 'assistant'; text: string }[]
  notes: string[]
  message: string
  error?: string
  done?: string
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Matches the text exactly, except that either kind of line ending is accepted. */
const pattern = (search: string) => new RegExp(search.split(/\r?\n/).map(escape).join('\\r?\\n'), 'g')

/** Where an edit goes. It must fit in exactly one place, so a fix can never land on the wrong lines. */
export function locate(text: string, e: Edit): { at: number; length: number; line: number } | string {
  if (!e.search.trim()) return 'The fix does not say which lines to change.'
  if (e.search.replace(/\r/g, '') === e.replace.replace(/\r/g, '')) return 'The fix changes nothing.'
  const found = [...text.matchAll(pattern(e.search))]
  if (!found.length) return `The lines to change were not found in ${e.file}.`
  if (found.length > 1) return `The lines to change appear ${found.length} times in ${e.file}, so the right place is unclear.`
  return { at: found[0].index, length: found[0][0].length, line: text.slice(0, found[0].index).split('\n').length }
}

/** Applies edits and leaves every other byte alone, including the file's own line endings. */
export function applyEdits(text: string, edits: Edit[]): string {
  const crlf = (text.match(/\r\n/g)?.length ?? 0) * 2 > (text.match(/\n/g)?.length ?? 0)
  for (const e of edits) {
    const p = locate(text, e)
    if (typeof p === 'string') throw new Error(p)
    text = text.slice(0, p.at) + e.replace.replace(/\r?\n/g, crlf ? '\r\n' : '\n') + text.slice(p.at + p.length)
  }
  return text
}

/** Before and after lines, with the unchanged start and end shown once. */
export function diffLines(e: Edit): { kind: ' ' | '-' | '+'; text: string }[] {
  const a = e.search.split(/\r?\n/), b = e.replace === '' ? [] : e.replace.split(/\r?\n/)
  let s = 0, t = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  while (t < a.length - s && t < b.length - s && a[a.length - 1 - t] === b[b.length - 1 - t]) t++
  const row = (kind: ' ' | '-' | '+') => (text: string) => ({ kind, text })
  return [...a.slice(0, s).map(row(' ')), ...a.slice(s, a.length - t).map(row('-')), ...b.slice(s, b.length - t).map(row('+')), ...a.slice(a.length - t).map(row(' '))]
}

interface Thread { id: number; status?: string; isDeleted?: boolean; threadContext?: { filePath?: string; rightFileStart?: { line: number } } | null; comments?: { content?: string; isDeleted?: boolean; commentType?: string; author?: { id?: string } }[] }
const MARK = /AI-PR-Reviewer/i
/** Open findings from the AI reviewer: its summary when it lists problems, and its comments on lines. */
export function aiFindings(threads: Thread[]): { id: number; where: string; text: string }[] {
  const first = (t: Thread) => t.comments?.find((c) => !c.isDeleted && c.commentType !== 'system')
  const bots = new Set(threads.map(first).filter((c) => c && MARK.test(c.content ?? '')).map((c) => c!.author?.id).filter(Boolean))
  return threads.filter((t) => !t.isDeleted && ['active', 'pending'].includes(t.status ?? '')).flatMap((t) => {
    const c = first(t), text = c?.content?.trim() ?? ''
    if (!text || !(MARK.test(text) ? /\[(critical|major|minor)\]/i.test(text) : bots.has(c!.author?.id))) return []
    const f = t.threadContext?.filePath
    return [{ id: t.id, where: f ? `${f}${t.threadContext?.rightFileStart ? ` line ${t.threadContext.rightFileStart.line}` : ''}` : 'whole pull request', text }]
  })
}

/** Does this git remote point at the given repository on the configured DevOps server? */
export function isRemote(remote: string, server: string, repo: string): boolean {
  try {
    const u = new URL(remote.trim()), path = decodeURIComponent(u.pathname).replace(/\/+$/, '').toLowerCase()
    return u.hostname === new URL(server).hostname && path.endsWith(`/_git/${repo.toLowerCase()}`)
  } catch { return false }
}
