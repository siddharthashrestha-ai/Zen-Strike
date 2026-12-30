// Takes the pictures for README.md. Everything in them is made up; nothing real is read.
//   npm run build, then node scripts/screenshots.mjs
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fakeDevOps, launch, pad, sandbox, write } from '../test/e2e/harness.mjs'
const out = 'docs/screenshots', box = sandbox(), ado = await fakeDevOps(), H = 'Microsoft.VSTS.Scheduling.'
mkdirSync(out, { recursive: true })
const at = (n) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(12, 0, 0, 0); return d }, key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
ado.add(1201, 'User Story', 'Export orders to CSV'); ado.add(1207, 'Bug', 'Totals are wrong after a refund')
let id = 3001
const task = (n, title, hours, group = 'User Story', category = 'Core Delivery', parent = 1201) => { ado.add(id, 'Task', title, { 'System.CreatedDate': at(n).toISOString(), [H + 'CompletedWork']: hours, [H + 'OriginalEstimate']: hours, 'System.Description': '<p>Built and tested.</p>', 'Custom.DevTaskGroup': group, 'Custom.TaskCategory': category }); if (parent) ado.items.get(id).relations.push({ rel: 'System.LinkTypes.Hierarchy-Reverse', url: ado.items.get(parent).url }); id++ }
task(1, 'Worked on streaming large order exports', 4); task(1, 'Worked on unit tests for the CSV writer', 2, 'User Story Testing'); task(1, 'Attended sprint planning', 1.5, 'Meetings', 'Collaboration', null); task(3, 'Worked on the export button and progress bar', 7.5); task(2, 'Worked on column mapping for exports', 6)
const plan = (title, hours, group, category, parent) => ({ title, hours, group, category, parent, parentTitle: parent && ado.items.get(parent).fields['System.Title'], description: 'Built and tested.' })
const chat = [{ role: 'assistant', text: 'I drafted 7 h across one story, one bug and stand-up. Did you do anything outside Claude today?' }, { role: 'user', text: 'I helped QA for 30 minutes' }, { role: 'assistant', text: 'Added 0.5 h for helping QA. Your day now adds up to 7.5 h.' }]
write(join(box.data, 'daily.json'), JSON.stringify({ handledDay: key(at(0)), days: { [key(at(0))]: { state: { date: key(at(0)), phase: 'ready', chat, loggedHours: 0, logged: [], dayHours: 7.5, sources: { prompts: 38, commits: 6, worklog: 1, stories: 2, notes: 1 }, results: [], thinking: false,
  plan: [plan('Worked on resuming an interrupted order export', 4, 'User Story', 'Core Delivery', 1201), plan('Worked on refund totals in the order summary', 2.5, 'Bug', 'Core Delivery', 1207), plan('Attended daily stand-up', 0.5, 'Scrum Events', 'Collaboration', null), plan('Helped QA reproduce the refund problem', 0.5, 'Help / Support (Internal Team)', 'Collaboration', null)] } } } }))
write(join(box.data, 'todos.json'), JSON.stringify(['Review the export pull request', 'Reply to QA about refunds', 'Update the release notes'].map((text, i) => ({ id: String(i), text, done: false, priority: i ? 'normal' : 'high', created: new Date().toISOString() }))))
write(join(box.data, 'launch.json'), JSON.stringify([{ id: 'x', kind: 'command', name: 'Web app', target: box.ws, command: 'npm start', delay: 0, enabled: true }]))
const keys = { open: 'Ctrl+Alt+Z', format: 'Ctrl+Alt+J', unescape: 'Ctrl+Alt+U', todo: 'Ctrl+Alt+T', note: 'Ctrl+Alt+P' }
const daily = { enabled: true, time: '17:50', windowMinutes: 1, days: [0, 1, 2, 3, 4, 5, 6], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws }
const a = await launch(box, { opening: false, radar: { enabled: false, notify: false }, daily }), p = a.page
const snap = async (name) => { await p.waitForTimeout(700); await p.screenshot({ path: join(out, `${name}.png`) }) }
await p.evaluate(() => window.zen.call('savePat', ['fake-token'])); await p.setViewportSize({ width: 1280, height: 820 }); await p.reload(); await p.waitForSelector('nav')
await p.evaluate(() => document.fonts.ready)
await a.go('Daily log'); await p.getByText('Here is what you did today').waitFor(); await snap('daily-draft')
await p.getByRole('button', { name: 'Yesterday' }).click(); await p.getByText('Yesterday is logged').waitFor(); await p.getByLabel('Title').nth(2).waitFor(); await p.getByLabel('Less time').nth(2).click(); await p.getByText('was 1.5 h.').waitFor(); await snap('change-yesterday')
await a.app.close()
// JSON page and home, with the default shortcuts only drawn, never registered, so this cannot take keys from the real app.
const b = await launch(box, { opening: false, radar: { enabled: false, notify: false }, daily }); const q = b.page
await b.app.evaluate(({ globalShortcut }) => { globalShortcut.register = () => true })
await q.evaluate((s) => window.zen.call('getSettings', []).then((r) => window.zen.call('saveSettings', [{ ...r.ok.settings, shortcuts: s }])), keys)
await q.setViewportSize({ width: 1280, height: 820 })
const pic = async (name) => { await q.waitForTimeout(700); await q.screenshot({ path: join(out, `${name}.png`) }) }
await b.go('Home'); await q.locator('.keys').waitFor(); await pic('home')
await b.go('JSON'); await q.getByText('You never need to paste here').waitFor()
await q.locator('.cm-content').fill('{"order":1042,"customer":{"name":"Asha","city":"Kathmandu"},"items":[{"sku":"TEA-01","qty":2,"price":4.5},{"sku":"CUP-07","qty":1,"price":12}],"paid":true,"notes":null}')
await q.getByRole('button', { name: 'Format', exact: true }).click(); await q.keyboard.press('Control+f'); await q.getByLabel('Search JSON').fill('price'); await pic('json')
await q.setViewportSize({ width: 600, height: 168 }); await q.goto(`${q.url().split(/[?#]/)[0]}?theme=dark&look=glass&opening=0&note=1#popup-note`); await q.getByLabel('New note').fill('Attended a 30 minute meeting with the BA'); await pic('quick-note')
await b.app.close(); ado.close()
