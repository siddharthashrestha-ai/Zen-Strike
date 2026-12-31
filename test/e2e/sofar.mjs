// A run during the day logs only the hours worked so far; the evening adds the rest. Uses Claude.
// "part morning" and "part keep" run one half, so they can run side by side.
import { join } from 'node:path'
import { check, fakeDevOps, launch, pad, sandbox, today, write } from './harness.mjs'
const only = process.argv[2], now = new Date(), mins = now.getHours() * 60 + now.getMinutes()
if (mins < 480 || mins > 1410) { console.log('SKIP needs a time between 8:00 and 23:30'); process.exit(2) }
const clock = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, sum = (l) => l.reduce((a, t) => a + t.hours, 0), H = 'Microsoft.VSTS.Scheduling.CompletedWork'
const setup = async () => {
  const box = sandbox(), ado = await fakeDevOps(); ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(41002, 'Bug', 'Export drops the last row'); ado.add(80000, 'Task', 'Older loose task')
  const lines = [], said = (ago, text) => { lines.push(JSON.stringify({ type: 'user', cwd: box.ws, timestamp: new Date(Date.now() - ago * 60_000).toISOString(), message: { content: text } })); write(join(box.home, 'projects', box.ws.replace(/[^A-Za-z0-9]/g, '-'), 's.jsonl'), lines.join('\n')) }
  const daily = { enabled: true, time: clock(1438), windowMinutes: 1, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws }
  return { box, ado, said, start: (o) => launch(box, { opening: false, daily: { ...daily, ...o } }), call: (a, n, ...x) => a.page.evaluate(([n, x]) => window.zen.call(n, x), [n, x]).then((r) => { if (r.error) throw new Error(r.error); return r.ok }) }
}
const show = (s) => console.log(s.plan.map((t) => `     ${t.hours} h  ${t.title}`).join('\n') + `\n     Claude: ${s.chat.at(-1)?.text}`)

if (only !== 'keep') {
  const { ado, said, start, call } = await setup()
  said(50, 'US 41001: implement rounding for split shifts in the payroll service'); said(40, 'add unit tests for the rounding'); said(30, 'bug 41002 export drops the last row, find why'); said(20, 'fix the export and test it'); said(10, 'update the readme for the rounding')
  let a = await start({ startTime: clock(mins - 60) }), p = a.page
  await call(a, 'savePat', 'fake-token'); await p.reload(); await p.waitForSelector('nav'); await a.go('Daily log'); await p.getByRole('button', { name: 'Run now' }).click(); await p.locator('fieldset:not([disabled]) .task').first().waitFor({ timeout: 150000 })
  let s = await call(a, 'daily'); show(s); await a.shot('sofar-morning')
  check(s.soFar === 1 && sum(s.plan) === 1, `one hour into the day drafts 1 h, not 7.5 h (${sum(s.plan)} h in ${s.plan.length} tasks)`)
  check(await p.getByLabel('Worked so far').inputValue() === '1' && await p.locator('.go .warn').count() === 0, 'the page says how many hours it counted, without a warning')
  await p.getByLabel('Worked so far').fill('1.5'); await p.keyboard.press('Tab'); await p.getByText('Adds up to 1 h, but you worked about 1.5 h so far.').waitFor(); check(true, 'the hours can be corrected'); await p.getByLabel('Worked so far').fill('1'); await p.keyboard.press('Tab'); await p.locator('.go .warn').waitFor({ state: 'detached' })
  await p.getByRole('button', { name: /^Yes, log/ }).click(); await p.getByText('Logged so far').waitFor({ timeout: 30000 }); await a.shot('sofar-logged')
  check(ado.log.reduce((n, w) => n + w.fields[H], 0) === 1, 'DevOps has 1 h'); check(/today at/.test(await p.locator('.when').innerText()), 'the run at the end of the day still comes')
  await a.app.close()
  // The same day, now that all its hours have passed.
  said(5, 'US 41001: handle overtime rounding across midnight and write its tests'); for (const id of ado.log.map((w) => w.id)) ado.items.get(id).today = true
  a = await start({ startTime: '00:00', time: clock(new Date().getHours() * 60 + new Date().getMinutes()), windowMinutes: 5 })
  for (let i = 0; i < 300; i++) { s = await call(a, 'daily'); if (s.phase === 'ready' && s.plan.length) break; await a.page.waitForTimeout(500) }
  show(s); check(s.loggedHours === 1 && s.soFar === undefined && sum(s.plan) === 6.5, `the evening run adds the missing 6.5 h (${sum(s.plan)} h)`)
  check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
}
if (only !== 'morning') {
  const { box, ado, said, start, call } = await setup(), mine = { parent: 41001, parentTitle: 'Payroll rounding', group: 'User Story', category: 'Core Delivery', hours: 1, title: 'Worked on my own morning title', description: 'My own words.' }
  let a = await start({ enabled: false }); await call(a, 'savePat', 'fake-token'); await a.app.close()
  said(90, 'US 41001: implement rounding for split shifts'); said(10, 'bug 41002 export drops the last row, fix it and test it')
  write(join(box.data, 'daily.json'), JSON.stringify({ late: {}, days: { [today]: { state: { date: today, phase: 'ready', plan: [mine], chat: [{ role: 'user', text: 'keep my title' }], loggedHours: 0, logged: [], dayHours: 7.5, soFar: 1, sources: { prompts: 1, commits: 0, worklog: 0, stories: 1 }, results: [], thinking: false } } } }))
  a = await start({ startTime: '00:00', time: clock(new Date().getHours() * 60 + new Date().getMinutes()), windowMinutes: 5 })
  let s; for (let i = 0; i < 300; i++) { s = await call(a, 'daily'); if (s.phase === 'ready' && s.soFar === undefined) break; await a.page.waitForTimeout(500) }
  show(s); const kept = s.plan.find((t) => t.title === mine.title)
  check(kept?.description === 'My own words.' && s.chat[0].text === 'keep my title', 'an unlogged morning draft keeps your words'); check(sum(s.plan) === 7.5 && s.plan.some((t) => t.parent === 41002), `and gets the work since then (${sum(s.plan)} h)`)
  check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
}
