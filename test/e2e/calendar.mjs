// Meetings from a calendar link. A stand-in for Claude writes down what it was sent, so nothing reaches the real one.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { check, fakeDevOps, launch, sandbox, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(), exe = join(box.dir, 'claude.exe'), sent = join(box.dir, 'sent.txt')
ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(80000, 'Task', 'Older loose task')
write(join(box.dir, 'claude.ps1'), `Add-Type -OutputAssembly '${exe}' -OutputType ConsoleApplication -TypeDefinition @'
using System; using System.IO; using System.Text;
public static class P { public static void Main() {
  string s = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8).ReadToEnd();
  File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "sent.txt"), s);
  Console.Write("{\\"structured_output\\":{\\"reply\\":\\"Drafted.\\",\\"tasks\\":[{\\"parent\\":41001,\\"group\\":\\"User Story\\",\\"category\\":\\"Core Delivery\\",\\"hours\\":6,\\"title\\":\\"Worked on rounding\\",\\"description\\":\\"x\\"}]}}");
} }
'@`)
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(box.dir, 'claude.ps1')])
const stamp = (d) => d.toISOString().replace(/[-:]|\.\d+/g, ''), mid = new Date(); mid.setHours(0, 0, 0, 0)
const ev = (id, from, to, title) => `BEGIN:VEVENT\r\nUID:${id}\r\nDTSTART:${stamp(from)}\r\nDTEND:${stamp(to)}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`
const min = (n) => new Date(mid.getTime() + n * 6e4), soon = (n) => new Date(Date.now() + n * 6e4)
let status = 200, hide = false, asked = 0
const srv = createServer((q, r) => { asked++; r.writeHead(status); r.end(q.url.endsWith('.html') ? '<html></html>' : `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${ev('a', min(0), min(1), hide ? 'Busy' : 'Zebra sprint planning US 41001')}${ev('b', min(1), min(2), hide ? 'Tentative' : 'Quokka budget review')}${ev('c', soon(-1), soon(90), 'Walrus still running')}END:VCALENDAR\r\n`) })
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
const host = `http://127.0.0.1:${srv.address().port}`, link = `${host}/very-secret/calendar.ics`
const { app, page: p, errors, go, shot } = await launch(box, { opening: false, claudePath: exe, daily: { url: ado.url, project: 'Zen', workspace: box.ws } })
const raw = (name, ...args) => p.evaluate(([n, a]) => window.zen.call(n, a), [name, args]), call = async (...a) => { const r = await raw(...a); if (r.error) throw new Error(r.error); return r.ok }
await call('savePat', 'fake-token')
await go('Settings')
const field = p.getByLabel('Private calendar link'), save = p.getByRole('button', { name: 'Save link' })
await field.fill(`${host}/very-secret/calendar.html`); await save.click(); await p.getByText('Copy the ICS link, not the HTML link').waitFor()
check(!existsSync(join(box.data, 'calendar-link.bin')), 'a wrong link is explained and not saved')
check(/starts with https/.test((await raw('saveCalendar', 'http://example.test/a.ics')).error), 'an unencrypted address is refused')
await field.fill(link); await save.click(); await p.getByText('Calendar connected.').waitFor(); await p.getByText('A link is saved').waitFor(); await field.scrollIntoViewIfNeeded(); await shot('calendar-settings')
check(!readFileSync(join(box.data, 'calendar-link.bin')).toString('latin1').includes('very-secret'), 'the link is encrypted on disk')

await call('dailyDraft'); let s = await call('daily')
check(s.plan.map((t) => `${t.title}|${t.group}|${t.parent}|${t.hours}`).join() === 'Attended Zebra sprint planning US 41001|Scrum Events|41001|0.5,Attended Quokka budget review|Meetings||0.5'.replace('||', '|null|'), `only finished meetings are drafted (${s.plan.map((t) => t.title).join(', ')})`)
check(!/hides the meeting titles/.test(s.chat[0].text), 'a calendar with titles gives no warning')
check(!existsSync(sent) && /2 finished meetings/.test(s.chat[0].text), 'a day with only meetings needs no Claude')
hide = true; await call('dailyDraft'); s = await call('daily'); hide = false
check(s.plan.map((t) => t.title).join() === 'Attended a meeting,Attended a meeting (2)' && /Can view all details/.test(s.chat[0].text), 'a link without titles says how to get them')

await call('addNote', 'Fixed the rounding on story 41001'); await call('dailyDraft'); s = await call('daily')
let text = readFileSync(sent, 'utf8')
check(!/zebra|quokka|walrus/i.test(text) && text.includes('Calendar meetings of 1 h') && text.includes('Left to log: 6.5 h'), 'Claude hears only the hours, not the titles')
check(s.plan.length === 3 && s.plan.filter((t) => t.meeting).length === 2, 'meetings and work are in one draft')
await call('dailyChat', 'Merge the small tasks'); text = readFileSync(sent, 'utf8'); s = await call('daily')
check(!/zebra|quokka/i.test(text) && s.plan.length === 3, 'a chat keeps the titles private and the meetings in place')
await go('Daily log'); await p.locator('.task').nth(2).waitFor(); await shot('calendar-draft')
const include = p.getByLabel('Include meetings'), again = p.getByRole('button', { name: 'Run again' }), before = asked
await include.uncheck(); await again.click(); for (let i = 0; i < 100; i++) { s = await call('daily'); if (s.phase === 'ready' && s.plan.length === 1) break; await p.waitForTimeout(100) }
check(asked === before && !s.plan.some((t) => t.meeting) && !/calendar/i.test(s.chat[0].text) && !(await call('getSettings')).settings.daily.useMeetings, 'without Include meetings a run does not read the calendar, and the choice is kept')
await shot('calendar-off'); await include.check(); await again.click(); await p.locator('.task').nth(2).waitFor()
check((await call('daily')).plan.filter((t) => t.meeting).length === 2, 'with Include meetings they are drafted again')
await p.getByRole('button', { name: /^Remove .*Quokka/ }).click(); await p.waitForTimeout(300)
await p.getByRole('button', { name: 'Yes, log these 2 tasks' }).click(); await p.getByText('Today is logged').waitFor({ timeout: 20000 })
const made = ado.log.find((w) => /Zebra/.test(w.fields['System.Title']))
check(ado.log.length === 2 && made?.fields['Custom.DevTaskGroup'] === 'Scrum Events' && made.relations[0].url.endsWith('41001'), 'only the meetings you keep are logged, under their story')

await call('addNote', 'Attended Quokka budget review for 2 hours'); rmSync(sent); await call('dailyDraft'); s = await call('daily')
check(!s.plan.some((t) => t.meeting) && /already cover them/.test(s.chat[0].text), 'a note or a logged task is not counted twice')
const cfg = (await call('getSettings')).settings; await call('saveSettings', { ...cfg, daily: { ...cfg.daily, shareMeetings: true } })
for (const n of await call('notes')) if (/Quokka/.test(n.text)) await call('removeNote', n.id)
await call('dailyDraft'); check(readFileSync(sent, 'utf8').includes('Attended Quokka budget review (0.5 h)'), 'with your permission Claude sees the titles')
status = 404; await call('dailyDraft'); s = await call('daily')
check(s.phase === 'ready' && /Your calendar answered 404/.test(s.chat[0].text) && !JSON.stringify(s).includes('very-secret') && s.plan.length === 1, 'without the calendar the draft still works, and the link stays secret')
await call('saveCalendar', ''); check(!(await call('getSettings')).hasCalendar, 'the link can be removed')
await go('Home'); await go('Daily log'); await again.or(p.getByRole('button', { name: 'Run now' })).first().waitFor(); check(await include.count() === 0, 'without a calendar the choice is not shown')
check(errors.length === 0, `no page errors ${errors.join(' | ')}`); await app.close(); srv.close(); ado.close()
