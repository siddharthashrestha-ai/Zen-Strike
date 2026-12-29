// Logging and changing yesterday and the days before. One draft uses Claude.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fakeDevOps, launch, pad, sandbox, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(), H = 'Microsoft.VSTS.Scheduling.CompletedWork', E = 'Microsoft.VSTS.Scheduling.OriginalEstimate'
const at = (n, h = 12) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d }, key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const made = (id, n, title, hours) => ado.add(id, 'Task', title, { 'System.CreatedDate': at(n).toISOString(), 'System.State': 'Closed', [H]: hours, [E]: hours, 'Custom.DevTaskGroup': 'Meetings', 'Custom.TaskCategory': 'Collaboration' })
ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(80000, 'Task', 'Older loose task')
made(501, 1, 'Attended planning meeting', 1); made(502, 1, 'Worked on the export', 6.5); made(503, 4, 'Too old to change', 7)
const said = (n, text) => JSON.stringify({ type: 'user', cwd: box.ws, timestamp: at(n, 10).toISOString(), message: { content: text } })
write(join(box.home, 'projects', box.ws.replace(/[^A-Za-z0-9]/g, '-'), 's.jsonl'), [said(2, 'US 41001 implement payroll rounding for split shifts'), said(0, 'write a unicorn animation for the login page')].join('\n'))
write(join(box.data, 'daily.json'), JSON.stringify({ handledDay: key(at(0)), state: { date: key(at(1)), phase: 'idle', plan: [], chat: [], loggedHours: 0, logged: [], dayHours: 7.5, sources: { prompts: 0, commits: 0, worklog: 0, stories: 0 }, results: [], thinking: false } }))
const a = await launch(box, { daily: { enabled: false, time: '00:00', windowMinutes: 1, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws } }), p = a.page
await p.evaluate(() => window.zen.call('savePat', ['fake-token'])); await p.reload(); await p.waitForSelector('nav')
const tasks = ['501', '502'].map(Number), hide = (n) => tasks.forEach((i) => { ado.items.get(i).fields['System.CreatedDate'] = at(n).toISOString() })
hide(4); await p.reload(); await p.getByText('Nothing is logged for yesterday').waitFor(); await a.shot('home-missed'); hide(1)
await p.getByRole('button', { name: 'Log yesterday' }).click()
const seg = p.locator('.dayswitch'), tab = async (n) => { if (n < 2) return seg.locator(':scope > button').nth(n).click(); await seg.getByRole('button', { name: /^Earlier days/ }).click(); if (n === 2) await a.shot('older-days'); await p.locator('.daymenu button').nth(n - 2).click() }, info = async (n) => (n < 2 ? seg.locator(':scope > button').nth(n).getAttribute('title') : p.locator('.daymenu small').nth(n - 2).textContent())
await p.getByText('Yesterday is logged').waitFor(); check(await seg.locator(':scope > [aria-pressed=true]').innerText() === 'Yesterday', 'Home opens yesterday'); await tab(0)
await p.getByText('Log today in one press').waitFor(); check(await p.locator('.daymenu button').count() === 2 && await p.getByText('3 days').count() === 0, 'only today and yesterday are on show')
await tab(1); await p.getByText('Yesterday is logged').waitFor(); await p.getByLabel('Title').nth(1).waitFor()
check(await p.getByLabel('Title').count() === 2 && await info(1) === '7.5 h logged', "yesterday shows yesterday's tasks, also when they were logged elsewhere")
await p.getByLabel('Less time').first().click(); await p.getByRole('button', { name: 'Save to DevOps' }).click(); await p.locator('.savebar').waitFor({ state: 'detached' })
check(ado.items.get(501).fields[H] === 0.5 && ado.items.get(501).fields[E] === 0.5 && ado.items.get(502).rev === 1, "yesterday's hours are changed, the other task is untouched"); await a.shot('yesterday')
// The forgotten day, with a note added afterwards.
await tab(2); await p.getByText('Nothing is logged for').waitFor(); await a.shot('forgotten')
await p.getByLabel('New note').fill('Attended a 30 minute meeting with the BA'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await p.getByText('Added later').waitFor()
await p.locator('.stage').getByRole('button', { name: /^Draft / }).click(); await p.getByText('Here is what you did on').waitFor({ timeout: 150000 }); await p.locator('fieldset:not([disabled]) .task').first().waitFor({ timeout: 150000 }); await a.shot('past-draft')
const titles = await p.getByLabel('Title').evaluateAll((l) => l.map((x) => x.value)), text = titles.join(' | ')
check(/rounding/i.test(text) && /BA/.test(text) && !/unicorn|animation/i.test(text), `the draft uses that day's work and note, not today's (${text})`)
check(await p.getByText('DevOps always shows the day a task was created').count() === 1, 'it says what DevOps will show')
await tab(0); await p.getByText('Log today in one press').waitFor(); check(await p.waitForFunction(() => document.querySelector('.daymenu small')?.textContent === 'Draft waiting', null, { timeout: 15000 }).then(() => true, () => false), 'the draft of another day waits while you look at today')
await tab(2); await p.getByRole('button', { name: /^Yes, log/ }).click(); await p.getByText('is logged', { exact: false }).first().waitFor({ timeout: 30000 })
await p.waitForFunction(() => /h logged/.test(document.querySelector('.daymenu small').textContent)); check(await info(0) === 'Nothing logged', 'late tasks count for their own day, not for today')
check(JSON.parse(readFileSync(join(box.data, 'daily.json'), 'utf8')).handledDay === key(at(0)) && ado.log.every((w) => w.states.at(-1) === 'Closed'), 'and they are closed in DevOps')
const late = ado.log[0], again = await p.evaluate(([t, d]) => window.zen.call('dailyLogged', [d]).then((r) => r.ok.some((x) => x.title === t)), [late.fields['System.Title'], key(at(2))]); check(again, 'late tasks can be changed again')
for (const [name, args] of [['dailyDraft', [key(at(4))]], ['dailyLogged', [key(at(4))]], ['dailyOpen', ['2020-01-01']], ['daily', [key(at(-1))]], ['addNote', ['x', key(at(4))]]]) { const r = await p.evaluate(([n, x]) => window.zen.call(n, x), [name, args]); if (!r.error) check(false, `${name} accepts a closed day`) }
check(ado.items.get(503).rev === 1, 'older and future days are refused')
check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
