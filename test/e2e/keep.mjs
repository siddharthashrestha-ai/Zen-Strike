// Nothing the developer wrote may get lost: drafts survive the scheduled run, and repeated titles are logged. No Claude calls.
import { join } from 'node:path'
import { check, fakeDevOps, launch, pad, sandbox, today, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(), title = 'Worked on testing payroll rounding'
ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(500, 'Task', title)
ado.items.get(41001).relations.push({ rel: 'System.LinkTypes.Hierarchy-Forward', url: ado.items.get(500).url })
const cfg = { opening: false, daily: { enabled: false, time: '00:00', windowMinutes: 20, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws } }
const call = (a, name, ...args) => a.page.evaluate(([n, x]) => window.zen.call(n, x), [name, args]).then((r) => { if (r.error) throw new Error(r.error); return r.ok })
const task = (o) => ({ parent: 41001, parentTitle: 'Payroll rounding', group: 'User Story', category: 'Core Delivery', hours: 3.5, title, description: 'My own words.', ...o })
const seed = (o) => write(join(box.data, 'daily.json'), JSON.stringify({ late: {}, days: { [today]: { state: { date: today, phase: 'ready', plan: [], chat: [], loggedHours: 0, logged: [], dayHours: 7.5, sources: { prompts: 0, commits: 0, worklog: 0, stories: 0 }, results: [], thinking: false, ...o } } } }))
/** Starts the app while the run is due, and waits until that run has been handled. */
const due = async (o) => {
  seed(o)
  const n = new Date(), a = await launch(box, { ...cfg, daily: { ...cfg.daily, enabled: true, time: `${pad(n.getHours())}:${pad(n.getMinutes())}` } })
  for (let i = 0; i < 100 && !a.app.windows().some((w) => w.url().includes('#popup-daily')); i++) await a.page.waitForTimeout(100)
  const shown = a.app.windows().some((w) => w.url().includes('#popup-daily')), s = await call(a, 'daily')
  await a.app.close()
  return { shown, s }
}
let a = await launch(box, cfg); await call(a, 'savePat', 'fake-token'); await a.app.close()

let r = await due({ plan: [task()], chat: [{ role: 'user', text: 'my correction' }] })
check(r.shown && r.s.plan[0]?.description === 'My own words.' && r.s.chat[0]?.text === 'my correction', 'the scheduled run shows an unlogged draft and leaves it alone')
r = await due({ chat: [{ role: 'user', text: 'I was in meetings' }] })
check(r.shown && r.s.chat[0]?.text === 'I was in meetings', 'a conversation without tasks is kept too')
r = await due({ phase: 'idle' })
check(r.shown && r.s.phase === 'ready' && /found no notes/.test(r.s.chat[0]?.text), 'without a draft the scheduled run still makes one')

seed({ plan: [task(), task({ title: 'Worked on a new thing', hours: 4 })] })
a = await launch(box, cfg); await call(a, 'dailyApprove', (await call(a, 'daily')).plan)
let s = await call(a, 'daily')
check(s.phase === 'done' && s.loggedHours === 7.5 && ado.log.length === 2, `a title from an earlier day is logged again today (${s.loggedHours} h)`)
await a.app.close(); seed({ plan: [task()] })
a = await launch(box, cfg); await call(a, 'dailyApprove', (await call(a, 'daily')).plan); s = await call(a, 'daily')
check(s.results[0]?.status === 'skipped' && ado.log.length === 2, 'the same title on the same day is still never created twice')
check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
