// A new run time on a day that is already logged. Waits for one real run, so it takes about a minute.
import { join } from 'node:path'
import { check, fakeDevOps, launch, pad, sandbox, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(), n = new Date(), today = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`
const at = (min) => { const d = new Date(Date.now() + min * 60_000); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
if (n.getHours() * 60 + n.getMinutes() < 10 || n.getHours() * 60 + n.getMinutes() > 1430) { console.log('SKIP too close to midnight'); ado.close(); process.exit(2) }
const H = 'Microsoft.VSTS.Scheduling.', logged = [{ id: 501, title: 'Attended planning meeting', hours: 1 }]
ado.add(501, 'Task', 'Attended planning meeting', { 'System.CreatedDate': n.toISOString(), 'System.State': 'Closed', [H + 'CompletedWork']: 1, [H + 'OriginalEstimate']: 1 }); ado.items.get(501).today = true
write(join(box.data, 'daily.json'), JSON.stringify({ handledDay: today, days: { [today]: { state: { date: today, phase: 'done', plan: [], chat: [], loggedHours: 1, logged, dayHours: 7.5, sources: { prompts: 0, commits: 0, worklog: 0, stories: 0 }, results: [], thinking: false } } } }))
const a = await launch(box, { daily: { enabled: true, time: '23:59', windowMinutes: 20, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws } }), p = a.page
await p.evaluate(() => window.zen.call('savePat', ['fake-token'])); await p.reload(); await p.waitForSelector('nav'); await a.go('Daily log')
const when = p.locator('.when'), set = async (t) => { await p.getByRole('button', { name: 'Run time' }).click(); if (t) await p.getByLabel('Run time, typed').fill(t); await p.getByRole('button', { name: 'Set time' }).click() }
const says = (re) => when.filter({ hasText: re }).waitFor({ timeout: 8000 }).then(() => true, () => false), state = () => p.evaluate(() => window.zen.call('daily', []).then((r) => r.ok))
check(await says(/tomorrow at/), 'a logged day waits for tomorrow by itself')
await set(); check(await says(/today at/), 'setting the same time again runs it today')
await set(at(-8)); check(await says(/tomorrow at/), 'a time that has passed starts tomorrow'); check((await state()).phase === 'done', 'and nothing runs now')
await set(at(1)); check(await says(/today at|Starting now|Running now/), 'a time just ahead runs today, although today is logged'); await a.shot('schedule')
const end = Date.now() + 95_000; while ((await state()).phase === 'done' && Date.now() < end) await p.waitForTimeout(1000)
for (let i = 0; i < 20 && (await state()).phase !== 'ready'; i++) await p.waitForTimeout(500)
const s = await state(); check(s.phase === 'ready' && s.loggedHours === 1, `it really runs and keeps what is logged (${s.phase}, ${s.loggedHours} h)`)
check(await says(/tomorrow at/), 'then it waits for tomorrow'); check(ado.log.length === 0, 'nothing is sent without a yes')
check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
