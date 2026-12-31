import { net } from 'electron'
import { meetingsOn, type Meeting } from '../shared/meetings'
import { readCalendar } from './store'

const MAX = 30e6
const safe = (x: string) => { const u = new URL(x); return u.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(u.hostname) }

/** The link is as good as a password, so it never appears in a message. */
export function cleanLink(link: string): string {
  const s = link.trim().replace(/^webcals?:\/\//i, 'https://')
  try { if (safe(s)) return s } catch { /* reported below */ }
  throw new Error('Paste the full calendar link. It starts with https:// and ends with .ics.')
}

export async function readMeetings(day: string, now = Date.now(), link = readCalendar()): Promise<Meeting[]> {
  let r: Response, text: string
  try {
    r = await net.fetch(cleanLink(link), { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30_000) })
    if (r.url && !safe(r.url)) throw new Error()
    text = Number(r.headers.get('content-length')) > MAX ? '' : await r.text()
  } catch { throw new Error('Your calendar could not be reached. Check your internet connection and the link in Settings.') }
  if (!r.ok) throw new Error(`Your calendar answered ${r.status}. The link may have been switched off. Publish the calendar again and paste the new link in Settings.`)
  if (text.length > MAX || !/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) throw new Error('That link does not lead to a calendar. Copy the ICS link, not the HTML link.')
  try { return meetingsOn(text, day, now) } catch { throw new Error('Your calendar could not be read.') }
}
