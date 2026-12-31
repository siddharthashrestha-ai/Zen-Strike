import ICAL from 'ical.js'
import { dayKey } from './schedule'
import { storyIds } from './tasks'
import type { PlanTask } from './types'

export interface Meeting { title: string; start: number; end: number }

/** Marked by Outlook as something that is not a meeting you sat in. */
const AWAY = ['FREE', 'OOF', 'WORKINGELSEWHERE']
function skip(e: ICAL.Component): boolean {
  const text = (k: string) => String(e.getFirstPropertyValue(k) ?? '').toUpperCase()
  return text('status') === 'CANCELLED' || /^(cancell?ed|declined):/i.test(text('summary')) || ['PRIVATE', 'CONFIDENTIAL'].includes(text('class')) ||
    text('transp') === 'TRANSPARENT' || AWAY.includes(text('x-microsoft-cdo-busystatus')) || text('x-microsoft-cdo-alldayevent') === 'TRUE'
}

/** The meetings of one day that have ended by `now`, from the text of an iCalendar feed. */
export function meetingsOn(ics: string, day: string, now = Date.now()): Meeting[] {
  const root = new ICAL.Component(ICAL.parse(ics.replace(/^\uFEFF/, '').trim()) as any[])
  // Outlook names its time zones in its own way and describes them in the feed.
  ICAL.TimezoneService.reset()
  for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(new ICAL.Timezone(z))
  const events = root.getAllSubcomponents('vevent'), out: Meeting[] = []
  const uid = (e: ICAL.Component) => String(e.getFirstPropertyValue('uid') ?? '')
  /** Single meetings of a series that were moved or changed. They replace the one the series would give. */
  const moved = new Set(events.flatMap((e) => { const r = e.getFirstPropertyValue('recurrence-id') as ICAL.Time | null; return r ? [`${uid(e)}|${r.toJSDate().getTime()}`] : [] }))
  const dayEnd = new Date(`${day}T00:00`)
  dayEnd.setDate(dayEnd.getDate() + 1)
  for (const c of events) {
    try {
      if (skip(c)) continue
      const e = new ICAL.Event(c, { exceptions: [] })
      if (!e.startDate || e.startDate.isDate) continue
      const length = e.endDate.toJSDate().getTime() - e.startDate.toJSDate().getTime()
      const add = (start: Date) => { const end = start.getTime() + length; if (dayKey(start) === day && length > 0 && end <= now) out.push({ title: String(e.summary ?? '').replace(/\s+/g, ' ').trim(), start: start.getTime(), end }) }
      if (c.getFirstProperty('recurrence-id') || !e.isRecurring()) { add(e.startDate.toJSDate()); continue }
      const it = e.iterator()
      for (let t = it.next(), n = 0; t && n < 50_000; t = it.next(), n++) {
        const start = t.toJSDate()
        if (start >= dayEnd) break
        if (!moved.has(`${uid(c)}|${start.getTime()}`)) add(start)
      }
    } catch { /* one damaged entry must not hide the others */ }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end)
}

const PLAIN = new Set(['the', 'and', 'for', 'with', 'meeting', 'call', 'attended', 'weekly', 'daily', 'monthly'])
const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
/** Does this note or logged task already describe the meeting? One shared word is not enough, unless the text is about a meeting. */
export function covers(text: string, title: string): boolean {
  const need = words(title).filter((w) => !PLAIN.has(w)), have = new Set(words(text))
  return need.length > 0 && need.every((w) => have.has(w)) && (need.length > 1 || /\b(meeting|call|attend(ed)?|sync)\b/i.test(text))
}

/** A calendar shared without details gives only the state of each entry instead of its title. */
export const untitled = (title: string) => /^(busy|tentative|free|away|out of office|working elsewhere)?$/i.test(title.trim())

const SCRUM = /\b(scrum|stand-?\s?up|sprint|retro(spective)?|refinement|grooming)\b/i
/** Draft tasks for the meetings, without the ones that are already covered. */
export function meetingTasks(meetings: Meeting[], known: string[]): PlanTask[] {
  const used = new Set<string>()
  return meetings.filter((m) => !known.some((k) => covers(k, m.title))).map((m) => {
    const name = m.title.replace(/^((re|fw|fwd):\s*)+/i, '')
    const base = untitled(name) ? 'Attended a meeting' : `Attended ${name}`.slice(0, 110).trim()
    let title = base
    for (let n = 2; used.has(title.toLowerCase()); n++) title = `${base} (${n})`
    used.add(title.toLowerCase())
    return { parent: storyIds(name)[0] ?? null, group: SCRUM.test(name) ? 'Scrum Events' : 'Meetings', category: 'Collaboration', hours: Math.min(24, Math.max(0.5, Math.round((m.end - m.start) / 18e5) / 2)), title, description: '', meeting: true }
  })
}
