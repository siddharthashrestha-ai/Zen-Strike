// The scheduled card and the start-up countdown, as they appear when nobody has opened the app.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fakeDevOps, launch, pad, sandbox, today, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps()
ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(80000, 'Task', 'Older loose task')
write(join(box.home, 'projects', box.ws.replace(/[^A-Za-z0-9]/g, '-'), 's.jsonl'), JSON.stringify({ type: 'user', cwd: box.ws, timestamp: new Date(`${today}T09:00:00`).toISOString(), message: { content: 'US 41001 implement payroll rounding' } }))
const daily = { enabled: false, time: '00:00', windowMinutes: 20, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws }
let a = await launch(box, { daily })
await a.go('Settings'); await a.page.getByLabel('Personal access token').fill('fake-token'); await a.page.getByRole('button', { name: 'Save token' }).click(); await a.page.getByText('A token is saved.').waitFor()
await a.app.close()
const n = new Date()
a = await launch(box, { daily: { ...daily, enabled: true, time: `${pad(n.getHours())}:${pad(n.getMinutes())}` } }, ['--boot'])
await a.page.getByText('Is this what you did today?').waitFor({ timeout: 90000 })
check(a.app.windows().length === 1, 'the card appears on its own at the set time, with the draft ready')
await a.shot('popup-daily')
check(ado.log.length === 0, 'nothing is written before Yes')
await a.page.getByRole('button', { name: /^Yes, log/ }).click(); await a.page.getByText('Logged', { exact: true }).waitFor({ timeout: 30000 })
check(ado.log.length > 0 && ado.log.reduce((s, w) => s + w.fields['Microsoft.VSTS.Scheduling.CompletedWork'], 0) === 7.5, 'Yes logs exactly the shown 7.5 h')
check(JSON.parse(readFileSync(join(box.data, 'daily.json'), 'utf8')).handledDay === today, 'it will not ask again today')
await a.app.close()
write(join(box.data, 'launch.json'), JSON.stringify([{ id: 'x', kind: 'command', name: 'Say hi', target: box.ws, command: 'echo hi> ran.txt', delay: 0, enabled: true }]))
a = await launch(box, {}, ['--boot'])
const opened = Date.now(); a.page.on('crash', () => console.log('page crashed')); a.page.on('close', () => console.log(`     card closed after ${Date.now() - opened} ms`))
await a.page.getByText(/Starting your workspace in/).waitFor(); await a.shot('popup-boot')
await a.page.getByRole('button', { name: 'Start now' }).click(); const ran = () => { try { return readFileSync(join(box.ws, 'ran.txt'), 'utf8').trim() } catch { return '' } }
for (let i = 0; i < 100 && !ran(); i++) await new Promise((r) => setTimeout(r, 100))
check(ran() === 'hi', 'start-up countdown runs the steps')
await a.app.close(); ado.close()
