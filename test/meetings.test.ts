import { describe, expect, it } from 'vitest'
import { covers, meetingsOn, meetingTasks } from '../src/shared/meetings'

// Kathmandu, written the way Outlook does: a Windows zone name that only the feed itself explains.
const ZONE = 'BEGIN:VTIMEZONE\r\nTZID:Nepal Standard Time\r\nBEGIN:STANDARD\r\nDTSTART:16010101T000000\r\nTZOFFSETFROM:+0545\r\nTZOFFSETTO:+0545\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n'
const TZ = ';TZID=Nepal Standard Time:'
let n = 0
const ev = (o: Record<string, string>) => `BEGIN:VEVENT\r\n${Object.entries({ 'UID:': `u${n++}`, ...o }).map(([k, v]) => k + v).join('\r\n')}\r\nEND:VEVENT\r\n`
const at = (from: string, to: string, title: string, o = {}) => ev({ [`DTSTART${TZ}`]: from, [`DTEND${TZ}`]: to, 'SUMMARY:': title, ...o })
const cal = (...e: string[]) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ZONE}${e.join('')}END:VCALENDAR\r\n`
const utc = (h: number, m = 0, d = 29) => Date.UTC(2026, 11, d, h, m)
/** The local day of a moment, so these tests pass in every time zone. */
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const DAY = dayOf(utc(6)), titles = (ics: string, now = Infinity, day = DAY) => meetingsOn(ics, day, now).map((m) => m.title)

describe('calendar', () => {
  it("reads Outlook's own time zones", () => expect(meetingsOn(cal(at('20261229T114500', '20261229T124500', 'Planning')), DAY, Infinity)).toEqual([{ title: 'Planning', start: utc(6), end: utc(7) }]))
  it('leaves out what is not a meeting you sat in', () => {
    const t = ['20261229T114500', '20261229T124500'] as const
    expect(titles(cal(at(...t, 'Real'), at(...t, 'Gone', { 'STATUS:': 'CANCELLED' }), at(...t, 'Canceled: x'), at(...t, 'Declined: x'), at(...t, 'Secret', { 'CLASS:': 'PRIVATE' }), at(...t, 'Lunch', { 'TRANSP:': 'TRANSPARENT' }),
      at(...t, 'Leave', { 'X-MICROSOFT-CDO-BUSYSTATUS:': 'OOF' }), ev({ 'DTSTART;VALUE=DATE:': '20261229', 'DTEND;VALUE=DATE:': '20261230', 'SUMMARY:': 'Holiday' }), at('20261227T114500', '20261227T124500', 'Other day')))).toEqual(['Real'])
  })
  it('waits until a meeting has ended', () => {
    const c = cal(at('20261229T114500', '20261229T124500', 'Planning'))
    expect([titles(c, utc(6, 59)), titles(c, utc(7))]).toEqual([[], ['Planning']])
  })
  it('follows a series with a removed, a moved and a renamed meeting', () => {
    const series = (o = {}) => at('20261201T114500', '20261201T120000', 'Stand-up', { 'UID:': 's', ...o })
    expect(titles(cal(series({ 'RRULE:': 'FREQ=DAILY' })))).toEqual(['Stand-up'])
    expect(titles(cal(series({ 'RRULE:': 'FREQ=DAILY;UNTIL=20261220T000000Z' })))).toEqual([])
    expect(titles(cal(series({ 'RRULE:': 'FREQ=DAILY', [`EXDATE${TZ}`]: '20261229T114500' })))).toEqual([])
    const change = (from: string, to: string, title: string, was: string) => at(from, to, title, { 'UID:': 's', [`RECURRENCE-ID${TZ}`]: was })
    expect(titles(cal(series({ 'RRULE:': 'FREQ=DAILY' }), change('20261225T114500', '20261225T120000', 'Stand-up', '20261229T114500')))).toEqual([])
    expect(titles(cal(series({ 'RRULE:': 'FREQ=DAILY' }), change('20261229T124500', '20261229T130000', 'Long stand-up', '20261229T114500')))).toEqual(['Long stand-up'])
    expect(titles(cal(series({ 'RRULE:': 'FREQ=WEEKLY;BYDAY=TU' }), change('20261229T124500', '20261229T130000', 'From next week', '20270105T114500')))).toEqual(['Stand-up', 'From next week'])
  })
  it('one damaged entry does not hide the rest', () => expect(titles(cal(ev({ 'SUMMARY:': 'No time' }), at('20261229T114500', '20261229T124500', 'Good')))).toEqual(['Good']))
  it('refuses text that is not a calendar', () => expect(() => meetingsOn('<html>', DAY)).toThrow())
})

describe('meeting tasks', () => {
  const m = (title: string, minutes = 60) => ({ title, start: 0, end: minutes * 6e4 })
  it('become tasks with a group, hours and story', () => {
    const t = meetingTasks([m('Sprint planning'), m('FW: BA call on US 41001', 45), m('Quick chat', 10), m('', 30), m('Busy', 90), m('Tentative', 30), m('Tentative plan review', 30)], [])
    expect(t.map((x) => [x.title, x.group, x.hours, x.parent])).toEqual([['Attended Sprint planning', 'Scrum Events', 1, null], ['Attended BA call on US 41001', 'Meetings', 1, 41001],
      ['Attended Quick chat', 'Meetings', 0.5, null], ['Attended a meeting', 'Meetings', 0.5, null], ['Attended a meeting (2)', 'Meetings', 1.5, null], ['Attended a meeting (3)', 'Meetings', 0.5, null], ['Attended Tentative plan review', 'Meetings', 0.5, null]])
  })
  it('are not counted twice when a note or a logged task covers them', () => {
    expect(meetingTasks([m('Sprint planning'), m('Payroll design')], ['10:00  sprint planning took 2 hours', 'Attended Payroll design'])).toEqual([])
    expect(covers('planning the release notes', 'Planning')).toBe(false)
    expect(covers('attended planning for 1 hour', 'Planning')).toBe(true)
    expect(covers('worked on payroll', 'Payroll design')).toBe(false)
    expect(covers('attended a meeting', 'Weekly meeting')).toBe(false)
  })
})
