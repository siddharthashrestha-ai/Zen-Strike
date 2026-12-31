import { newer, parseRelease } from '../src/shared/update'
import { describe, expect, it } from 'vitest'
import { escapeText, expandNested, parse, print, sortKeys, unescapeText, childPath, JsonError } from '../src/shared/json'
import { cleanEdit, collectionUrl, fit, plainText, planErrors, planWarnings, noteIds, storyIds } from '../src/shared/tasks'
import { buildState, fresh, nextStep, type Radar, type RadarPr } from '../src/shared/radar'
import { countdown, dayName, firstWork, handledAfter, isDue, openDays, nextRun, parseTime, workedSoFar } from '../src/shared/schedule'

const fmt = (s: string, i: 0 | 2 = 0) => print(parse(s).root, i)

describe('json', () => {
  it('matches JSON.stringify on ordinary data', () => {
    const v = { a: [1, 2.5, -3e10, true, null], b: { c: 'x"y\n\u2028é', d: [], e: {} }, '': 'z' }
    for (const n of [0, 2, 4]) expect(print(parse(JSON.stringify(v)).root, n)).toBe(JSON.stringify(v, null, n))
  })
  it('keeps big integers, trailing zeros and duplicate keys', () => {
    expect(fmt('{"id":9223372036854775807,"n":1.10,"a":1,"a":2}')).toBe('{"id":9223372036854775807,"n":1.10,"a":1,"a":2}')
  })
  it('is safe with __proto__ and odd escapes', () => {
    expect(fmt('{"__proto__":{"x":1}}')).toBe('{"__proto__":{"x":1}}')
    expect(() => parse('"\\constructor"')).toThrow(JsonError)
  })
  it('repairs common mistakes and says so', () => {
    const r = parse("{a:'it',/*c*/ \"b\":[1,2,],} // end")
    expect(print(r.root, 0)).toBe('{"a":"it","b":[1,2]}')
    expect(r.repairs.length).toBe(4)
    expect(() => parse('{a:1}', false)).toThrow()
  })
  it('points at the error', () => {
    try { parse('{\n  "a": 1\n  "b": 2\n}'); throw new Error('no') } catch (e) { expect(e).toMatchObject({ line: 3, col: 3 }) }
    for (const bad of ['', '{', '[1', '"x', '{"a"}', '01', '1 2', '[,]', '{"a":}', '-', '"\\u12"']) expect(() => parse(bad), bad).toThrow(JsonError)
    expect(() => parse('['.repeat(100000))).toThrow(JsonError)
  })
  it('unescapes any number of layers, quoted or not', () => {
    const j = '{"a":"q\\"x","p":"C:\\\\t"}'
    let s = j
    for (let k = 1; k <= 3; k++) {
      s = JSON.stringify(s)
      expect(unescapeText(s)).toEqual({ text: j, layers: k })
      expect(unescapeText(s.slice(1, -1)).text).toBe(j)
    }
    expect(unescapeText(j)).toEqual({ text: j, layers: 0 })
    expect(unescapeText('plain').text).toBe('plain')
    expect(unescapeText(escapeText(j)).text).toBe(j)
  })
  it('expands JSON held inside strings', () => {
    const inner = JSON.stringify({ x: JSON.stringify([1]) })
    const r = expandNested(parse(JSON.stringify({ body: inner, t: '[not json', n: '12' })).root)
    expect(print(r.root, 0)).toBe('{"body":{"x":[1]},"t":"[not json","n":"12"}')
    expect(r.expanded).toBe(2)
  })
  it('sorts keys and builds paths', () => {
    expect(print(sortKeys(parse('{"b":1,"a":{"d":1,"c":2}}').root), 0)).toBe('{"a":{"c":2,"d":1},"b":1}')
    expect(childPath(childPath('$', 'a b'), 0)).toBe('$["a b"][0]')
  })
  it('handles a large document quickly', () => {
    const big = JSON.stringify(Array.from({ length: 60000 }, (_, i) => ({ id: i, name: `n${i}`, ok: true })))
    const t = performance.now()
    expect(fmt(big)).toBe(big)
    expect(performance.now() - t).toBeLessThan(4000)
  })
})

describe('tasks', () => {
  const ok = { parent: 41001, group: 'User Story', category: 'Core Delivery', hours: 2.5, title: 'Worked on x', description: '' }
  it('accepts valid plans and rejects unsafe ones', () => {
    expect(planErrors([ok])).toEqual([])
    for (const bad of [{ group: 'x' }, { category: 'x' }, { hours: 0.3 }, { hours: 0 }, { hours: NaN }, { title: ' ' }, { parent: 1.5 }]) expect(planErrors([{ ...ok, ...bad }]).length).toBe(1)
    expect(planErrors([])).toHaveLength(1)
    expect(planErrors([ok, ok])).toHaveLength(1)
  })
  it('warns when hours miss the day total', () => {
    expect(planWarnings([ok], 5, 7.5)).toEqual([])
    expect(planWarnings([ok], 0, 7.5)).toHaveLength(1)
  })
  it('finds story numbers and the collection', () => {
    expect(storyIds('US 41001, bug#12345 and story: 41001, port 50013')).toEqual([41001, 12345])
    expect(collectionUrl('https://h.example/Coll/Proj/_boards/')).toBe('https://h.example/Coll')
  })
  it.each([
    ['https://h.example/Coll', 'https://h.example/Coll'], ['https://dev.azure.com/org/Proj', 'https://dev.azure.com/org'],
    ['https://h.example/tfs/Coll/Proj/_boards', 'https://h.example/tfs/Coll'], ['https://h.example/tfs/Coll/', 'https://h.example/tfs/Coll'], ['https://h.example/tfsdata/Proj', 'https://h.example/tfsdata'],
    ['https://org.visualstudio.com/Proj', 'https://org.visualstudio.com'], ['https://org.visualstudio.com/', 'https://org.visualstudio.com'], ['https://org.visualstudio.com/DefaultCollection/Proj', 'https://org.visualstudio.com/DefaultCollection']
  ])('finds the collection of %s', (url, want) => expect(collectionUrl(url)).toBe(want))
})

describe('schedule', () => {
  const rule = { enabled: true, time: '17:50', windowMinutes: 20, days: [1, 2, 3, 4, 5] }
  const at = (h: number, m: number, d = 22) => new Date(2026, 11, d, h, m)
  it('fires once, inside the window, on chosen days', () => {
    expect(isDue(rule, at(17, 49), undefined)).toBe(false)
    expect(isDue(rule, at(17, 50), undefined)).toBe(true)
    expect(isDue(rule, at(18, 11), undefined)).toBe(false)
    expect(isDue(rule, at(17, 55), '2026-12-22')).toBe(false)
    expect(isDue(rule, at(17, 55, 26), undefined)).toBe(false)
  })
  it('says when it runs next', () => {
    const next = (n: Date, handled?: string, snooze?: number, r = rule) => nextRun(r, n, handled, snooze)?.toString()
    expect(next(at(9, 0))).toBe(at(17, 50).toString())
    expect(next(at(18, 0))).toBe(at(17, 50).toString())
    expect(next(at(18, 11))).toBe(at(17, 50, 23).toString())
    expect(next(at(9, 0), '2026-12-22')).toBe(at(17, 50, 23).toString())
    expect(next(at(20, 0, 25))).toBe(at(17, 50, 28).toString())
    expect(next(at(18, 0), undefined, at(18, 25).getTime())).toBe(at(18, 25).toString())
    expect(nextRun({ ...rule, enabled: false }, at(9, 0), undefined)).toBeNull()
    expect(nextRun({ ...rule, days: [] }, at(9, 0), undefined)).toBeNull()
    expect(next(at(18, 30), undefined, undefined, { ...rule, days: [2] })).toBe(at(17, 50, 29).toString())
    expect([0, 59e3, 59 * 6e4, 60 * 6e4, 130 * 6e4, 30 * 36e5].map(countdown)).toEqual(['now', 'in 1 min', 'in 59 min', 'in 1 h', 'in 2 h 10 min', 'in 1 day'])
  })
  it('honours a snooze past the window but not into tomorrow', () => {
    expect(isDue(rule, at(18, 30), undefined, at(18, 25).getTime())).toBe(true)
    expect(isDue(rule, at(18, 0), undefined, at(18, 25).getTime())).toBe(false)
    expect(isDue(rule, at(9, 0, 23), undefined, at(18, 25).getTime())).toBe(false)
  })
})

describe('radar', () => {
  const pr = (p: Partial<RadarPr> = {}): RadarPr => ({ id: 1, title: 't', repo: 'r', author: 'a', created: '', target: 'main', url: '', draft: false, conflicts: false, required: false, approvals: 0, changesFrom: [], comments: 0, ai: 0, build: 'none', ...p })
  const radar = (p: Partial<Radar> = {}): Radar => ({ updated: 1, loading: false, review: [], mine: [], builds: [], ...p })
  const b = (id: number, def: number, result?: string) => ({ id, status: result ? 'completed' : 'inProgress', result, sourceBranch: 'x', definition: { id: def, name: 'd' } })
  it('judges a build by the newest run of each pipeline', () => {
    expect(buildState([b(3, 1, 'succeeded'), b(2, 1, 'failed')])).toBe('passed')
    expect(buildState([b(3, 1, 'succeeded'), b(2, 2, 'failed')])).toBe('failed')
    expect(buildState([b(4, 1, 'canceled'), b(3, 1, 'failed')])).toBe('failed')
    expect(buildState([b(4, 1), b(3, 1, 'failed')])).toBe('running')
    expect(buildState([])).toBe('none')
  })
  it('puts the worst problem first', () => {
    expect(nextStep(pr({ conflicts: true, build: 'failed', approvals: 2 })).text).toBe('Fix merge conflicts')
    expect(nextStep(pr({ approvals: 2, comments: 1 })).text).toBe('1 open comment')
    expect(nextStep(pr({ approvals: 1 })).tone).toBe('ok')
  })
  it('alerts once, stays silent on the first look, and survives a failed build check', () => {
    const one = fresh(radar({ review: [pr()], mine: [pr({ id: 2, build: 'failed' })] }), undefined)
    expect(one.alerts).toEqual([])
    expect(fresh(radar({ review: [pr()], mine: [pr({ id: 2, build: 'failed' })] }), one.seen).alerts).toEqual([])
    const down = fresh(radar({ review: [pr(), pr({ id: 3 })], buildError: 'x' }), one.seen)
    expect(down.alerts.map((a) => a.key)).toEqual(['pr:review:3'])
    expect(fresh(radar({ review: [pr()], mine: [pr({ id: 2, build: 'failed' })] }), down.seen).alerts).toEqual([])
    const cleared = fresh(radar(), one.seen)
    expect(fresh(radar({ review: [pr()] }), cleared.seen).alerts).toHaveLength(1)
  })
})

describe('updates', () => {
  it('offers only a higher version', () => {
    expect([newer('0.5.1', '0.5.0'), newer('0.10.0', '0.9.9'), newer('1.0.0', '0.9.9')]).toEqual([true, true, true])
    expect([newer('0.5.0', '0.5.0'), newer('0.4.9', '0.5.0'), newer('latest', '0.5.0'), newer('0.6', '0.5.0')]).toEqual([false, false, false, false])
  })
  it('refuses a damaged or unsafe latest.json', () => {
    const good = { version: '0.5.1', file: 'Zen Strike Setup 0.5.1.exe', sha512: 'A'.repeat(128), notes: 'x' }
    expect(parseRelease(JSON.stringify(good)).sha512).toBe('a'.repeat(128))
    for (const bad of [{ file: '..\\evil.exe' }, { file: 'C:\\evil.exe' }, { file: 'run.bat' }, { sha512: '' }, { version: 'x' }]) expect(() => parseRelease(JSON.stringify({ ...good, ...bad }))).toThrow()
    for (const text of ['', 'null', '{']) expect(() => parseRelease(text)).toThrow()
  })
})

describe('typed times', () => {
  it.each([['5:50 pm', '17:50'], ['5:50\u202fPM', '17:50'], ['5pm', '17:00'], ['12am', '00:00'], ['12:05 p.m.', '12:05'], ['1750', '17:50'], ['530', '05:30'], ['9', '09:00']])('%s', (a, b) => expect(parseTime(a)).toBe(b))
  it.each(['', '25:00', '13pm', '5:75', 'soon', '0am'])('refuses %s', (a) => expect(parseTime(a)).toBeNull())
})
describe('logged tasks', () => {
  const t = { id: 1, rev: 3, url: '', rich: false, parent: null, title: 'Attended x', hours: 1, description: 'a', group: 'Meetings', category: 'Collaboration' }
  it('keeps only real changes', () => expect(cleanEdit(t, { hours: 0.5, title: ' Attended x ', group: 'Nonsense' })).toEqual({ rev: 3, hours: 0.5 }))
  it.each([{ hours: 0.3 }, { hours: -1 }, { hours: 25 }, { title: ' ' }, {}])('refuses %o', (e) => expect(cleanEdit(t, e)).toBeNull())
  it('never flattens a formatted description', () => expect(cleanEdit({ ...t, rich: true }, { description: 'b' })).toBeNull())
  it('reads descriptions', () => {
    expect(plainText('<p>a &lt;b&gt;<br>c &amp;lt;</p>')).toEqual({ text: 'a <b>\nc &lt;', rich: false })
    expect(plainText('<ul><li>x</li></ul>').rich).toBe(true)
  })
})

describe('open days', () => {
  it('goes back three days, also over a new year', () => expect(openDays(new Date(2027, 0, 2, 0, 5))).toEqual(['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30']))
  it('reaches Friday on a Monday', () => expect(dayName('2026-12-25', new Date(2026, 11, 28))).toBe('Friday'))
  it('names the days', () => expect(['2026-12-29', '2026-12-28', '2026-12-27'].map((d) => dayName(d, new Date(2026, 11, 29)))).toEqual(['Today', 'Yesterday', 'Sunday']))
})

describe('changing the schedule', () => {
  const now = new Date(2026, 11, 29, 13, 38), today = '2026-12-29'
  const rule = (time: string) => ({ enabled: true, time, windowMinutes: 20, days: [1, 2, 3, 4, 5] })
  const next = (time: string, logged: boolean) => nextRun(rule(time), now, handledAfter('time', time, now, today, logged))?.getDate()
  it('runs today when the time is ahead, also when today is logged', () => expect([next('13:40', true), next('13:38', true), next('13:40', false)]).toEqual([29, 29, 29]))
  it('waits for tomorrow when the time has passed', () => expect([next('13:30', true), next('13:30', false)]).toEqual([30, 30]))
  it('switching it on respects a time ahead', () => expect([handledAfter('on', '17:40', now, today, true), handledAfter('on', '13:30', now, today, true)]).toEqual([undefined, today]))
  it('changing the days does not repeat a logged day', () => expect([handledAfter('days', '17:40', now, today, true), handledAfter('days', '17:40', now, today, false)]).toEqual([today, undefined]))
})

describe('story numbers', () => {
  it('are read in any wording', () => {
    for (const t of ['user story id 78938', 'user story id: 78938', 'User Story ID #78938', 'story no. 78938', 'story number 78938', 'US-78938', 'US78938', 'userstory 78938', 'bug id 78938', 'story id is 78938', 'story (78938)', 'work item 78938']) expect([t, storyIds(t)]).toEqual([t, [78938]])
  })
  it('may stand alone in a note only', () => expect([noteIds('call about 78938, then #41001.'), storyIds('call about 78938')]).toEqual([[78938, 41001], []]))
  it('leaves other numbers alone', () => expect(noteIds('paid 12,500.75 at 10:30 on 2026-12-29, build 1.2.34567, 30 minutes')).toEqual([]))
})

describe('hours worked so far', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 31, h, m)
  it('counts from the start of the day', () => expect([at(9, 5), at(10), at(10, 40), at(14), at(16)].map((d) => workedSoFar(d, '09:00', undefined, 7.5))).toEqual([0.5, 1, 1.5, 5, 7]))
  it('is the whole day once the hours have passed', () => expect([workedSoFar(at(17, 50), '09:00', undefined, 7.5), workedSoFar(at(16, 30), '09:00', undefined, 7.5)]).toEqual([undefined, undefined]))
  it('starts earlier when there was earlier work, but not from a late night', () => {
    expect(workedSoFar(at(10), '09:00', firstWork(['09:40  b', '07:30  a', 'no time']), 7.5)).toBe(2.5)
    expect(workedSoFar(at(10), '09:00', firstWork(['00:20  late', '09:30  a']), 7.5)).toBe(1)
  })
  it('never goes below half an hour', () => expect(workedSoFar(at(8), '09:00', undefined, 7.5)).toBe(0.5))
  it('trims a draft that is too long, but not a meeting', () => {
    const t = (hours: number, meeting?: boolean) => ({ parent: null, group: 'Meetings', category: 'Collaboration', hours, title: `t${hours}`, description: '', meeting })
    expect(fit([t(5), t(2), t(0.5)], 2).map((x) => x.hours)).toEqual([0.5, 1, 0.5])
    expect(fit([t(2, true), t(3)], 1).map((x) => x.hours)).toEqual([2, 0.5])
  })
  it('warns against the hours so far', () => expect(planWarnings([{ parent: null, group: 'Meetings', category: 'Collaboration', hours: 2, title: 'x', description: '' }], 0, 7.5, 1)).toEqual(['Adds up to 2 h, but you worked about 1 h so far.']))
})
