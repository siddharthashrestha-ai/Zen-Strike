import type { LoggedTask, PlanTask, TaskEdit } from './types'

export const GROUPS = ['Ad-hoc Requests', 'Bug', 'Code Review', 'Documentation', 'Help / Support (Internal Team)',
  'Help / Support (Other Team)', 'Initiatives and OKR', 'Integration', 'Meetings', 'Other', 'Release',
  'Reporting, Reviews and Estimations', 'Research and Planning', 'Scrum Events', 'Tickets', 'Training',
  'User Story', 'User Story Documentation', 'User Story Testing']

export const CATEGORIES = ['Collaboration', 'Core Delivery', 'Operational & Admin', 'Reactive & Unplanned', 'Strategic & Growth']

export const total = (tasks: { hours: number }[]) => Math.round(tasks.reduce((s, t) => s + (Number(t.hours) || 0), 0) * 100) / 100

/** Problems that make a plan unsafe to write to DevOps. */
export function planErrors(plan: PlanTask[]): string[] {
  const out: string[] = []
  if (!plan.length) out.push('There are no tasks to log.')
  const seen = new Set<string>()
  plan.forEach((t, i) => {
    const n = `Task ${i + 1}`
    if (!t.title?.trim()) out.push(`${n} needs a title.`)
    else if (t.title.length > 255) out.push(`${n} has a title over 255 characters.`)
    const key = t.title?.trim().toLowerCase()
    if (key && seen.has(key)) out.push(`${n} repeats another task's title.`)
    seen.add(key)
    if (!GROUPS.includes(t.group)) out.push(`${n} needs a valid Dev Task Group.`)
    if (!CATEGORIES.includes(t.category)) out.push(`${n} needs a valid Task Category.`)
    if (!Number.isFinite(t.hours) || t.hours <= 0 || t.hours > 24 || !Number.isInteger(t.hours * 2)) out.push(`${n} needs hours in 0.5 steps.`)
    if (t.parent !== null && (!Number.isInteger(t.parent) || t.parent <= 0)) out.push(`${n} has an invalid work item number.`)
  })
  return out
}

/** Worth showing, but the developer may still log the plan. */
export function planWarnings(plan: PlanTask[], logged: number, dayHours: number, soFar?: number): string[] {
  const sum = total(plan) + logged
  if (!plan.length || Math.abs(sum - (soFar ?? dayHours)) < 0.01) return []
  return [soFar === undefined ? `Adds up to ${sum} h, but your day is ${dayHours} h.` : `Adds up to ${sum} h, but you worked about ${soFar} h so far.`]
}

/** Takes half hours from the longest tasks until the draft fits. Meetings keep their real length. */
export function fit(plan: PlanTask[], left: number): PlanTask[] {
  const out = plan.map((t) => ({ ...t }))
  while (total(out) > left) {
    const t = out.filter((x) => !x.meeting && x.hours > 0.5).sort((a, b) => b.hours - a.hours)[0]
    if (!t) break
    t.hours -= 0.5
  }
  return out
}

/** Keeps only real, allowed changes to a logged task. Used for Claude's answer and for the page alike. */
export function cleanEdit(t: LoggedTask, e: Partial<Omit<TaskEdit, 'rev'>>): TaskEdit | null {
  const out: TaskEdit = { rev: t.rev }
  const title = typeof e.title === 'string' ? e.title.trim() : t.title
  if (title && title.length <= 255 && title !== t.title) out.title = title
  if (typeof e.hours === 'number' && Number.isInteger(e.hours * 2) && e.hours > 0 && e.hours <= 24 && e.hours !== t.hours) out.hours = e.hours
  if (!t.rich && typeof e.description === 'string' && e.description.trim() !== t.description.trim()) out.description = e.description.trim()
  if (e.group && GROUPS.includes(e.group) && e.group !== t.group) out.group = e.group
  if (e.category && CATEGORIES.includes(e.category) && e.category !== t.category) out.category = e.category
  return Object.keys(out).length > 1 ? out : null
}

/** DevOps descriptions are HTML. Plain ones become text; anything with real formatting is left alone. */
export function plainText(html: string): { text: string; rich: boolean } {
  const rich = /<(?!\/?(p|br|div|span)\b)[a-z]/i.test(html) || /<(p|div|span)\s[^>]*\b(style|class)=/i.test(html)
  const text = html.replace(/<br\s*\/?>(?=<\/(p|div)>)/gi, '').replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), rich }
}

const STORY = /\b(?:US|WI|user\s*story|userstory|story|bug|work\s*item|PBI)s?\s*(?:(?:id|no|num|number)\b\.?)?\s*(?:is\b)?\s*[#:(-]*\s*(\d{4,7})\b/gi
/** The address of a work item in the browser. */
const LINK = /\/_workitems\/(?:edit\/|\?id=)(\d+)/gi
export function storyIds(text: string): number[] {
  return [...new Set([...text.matchAll(STORY), ...text.matchAll(LINK)].map((m) => Number(m[1])))]
}
/** Notes are short and written on purpose, so a loose number there may be a work item too. DevOps decides. */
export function noteIds(text: string): number[] {
  return [...new Set([...storyIds(text), ...[...text.matchAll(/(?<![\w.,-])#?(\d{5,7})(?![\w-]|[.,]\d)/g)].map((m) => Number(m[1]))])]
}

/**
 * https://host/Collection[/Project/...] -> https://host/Collection
 * Older servers put /tfs before the collection, and on visualstudio.com the host itself is the collection.
 */
export function collectionUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '')
  const old = /^(https?:\/\/[^/]+\.visualstudio\.com)(\/DefaultCollection(?=\/|$))?/i.exec(u)
  if (old) return old[0]
  return /^(https?:\/\/[^/]+\/(?:tfs\/)?[^/]+)/i.exec(u)?.[1] ?? u
}
