export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** How many days back tasks can still be logged and changed. */
export const DAYS_BACK = 3
/** Today first, then the days that can still be logged. */
export const openDays = (now = new Date()) => Array.from({ length: DAYS_BACK + 1 }, (_, i) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)))
/** "Today", "Yesterday" or the name of the weekday. */
export function dayName(day: string, now = new Date()) {
  const i = openDays(now).indexOf(day)
  return i === 0 ? 'Today' : i === 1 ? 'Yesterday' : new Date(`${day}T12:00`).toLocaleDateString('en', { weekday: 'long' })
}

export function minutesOf(time: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export const timeOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Reads a time the way people type it, such as 5:50 pm, 5pm, 17:50 or 1750. */
export function parseTime(s: string): string | null {
  const m = /^(\d{1,2})[:. ]?(\d{2})?\s*(?:([ap])\.?\s?(?:m\.?)?)?$/i.exec(s.trim())
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0), half = m[3]?.toLowerCase()
  if (min > 59 || h > 23 || (half && (h < 1 || h > 12))) return null
  if (half) h = (h % 12) + (half === 'p' ? 12 : 0)
  return timeOf(h * 60 + min)
}

interface Rule { enabled: boolean; time: string; windowMinutes: number; days: number[] }

/** Due inside [time, time + window] on a chosen day, once a day; a snooze overrides the window. */
export function isDue(rule: Rule, now: Date, handledDay: string | undefined, snoozeUntil?: number): boolean {
  if (!rule.enabled || handledDay === dayKey(now)) return false
  if (snoozeUntil) return now.getTime() >= snoozeUntil && dayKey(new Date(snoozeUntil)) === dayKey(now)
  const start = minutesOf(rule.time)
  if (start === null || !rule.days.includes(now.getDay())) return false
  const at = now.getHours() * 60 + now.getMinutes()
  return at >= start && at <= start + rule.windowMinutes
}

/**
 * The handled day after the schedule was changed. A time that is still ahead runs today, also when today
 * was already logged. A chosen time that has passed waits for the next day.
 */
export function handledAfter(change: 'time' | 'on' | 'days', time: string, now: Date, handledDay: string | undefined, logged: boolean): string | undefined {
  const ahead = (minutesOf(time) ?? -1) >= now.getHours() * 60 + now.getMinutes()
  if (change === 'time') return ahead ? undefined : dayKey(now)
  if (change === 'on' && ahead) return undefined
  return logged ? handledDay : undefined
}

/** When the automation runs next. A time at or before now means it is due this moment. Null when it is off. */
export function nextRun(rule: Rule, now: Date, handledDay: string | undefined, snoozeUntil?: number): Date | null {
  const start = minutesOf(rule.time)
  if (!rule.enabled || start === null) return null
  const today = dayKey(now)
  if (snoozeUntil && handledDay !== today && dayKey(new Date(snoozeUntil)) === today) return new Date(snoozeUntil)
  for (let i = 0; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 0, start)
    if (!rule.days.includes(d.getDay())) continue
    if (i === 0 && (handledDay === today || now.getHours() * 60 + now.getMinutes() > start + rule.windowMinutes)) continue
    return d
  }
  return null
}

export function countdown(ms: number): string {
  const m = Math.ceil(ms / 60_000)
  if (m <= 0) return 'now'
  if (m < 60) return `in ${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `in ${h} h${m % 60 ? ` ${m % 60} min` : ''}`
  const d = Math.round(h / 24)
  return `in ${d} ${d === 1 ? 'day' : 'days'}`
}

/** The first moment of work in lines that start with a time. Anything before 5:00 belongs to a late night. */
export function firstWork(lines: string[]): number | undefined {
  const at = lines.map((l) => minutesOf(l.slice(0, 5))).filter((m): m is number => m !== null && m >= 300)
  return at.length ? Math.min(...at) : undefined
}

/** Hours worked until now, in half hours. Undefined once the whole day has passed. */
export function workedSoFar(now: Date, startTime: string, first: number | undefined, dayHours: number): number | undefined {
  const at = now.getHours() * 60 + now.getMinutes(), start = Math.min(minutesOf(startTime) ?? 540, first ?? Infinity)
  const h = Math.max(0.5, Math.round((at - start) / 30) / 2)
  return h < dayHours ? h : undefined
}
