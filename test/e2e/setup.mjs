// Quick notes, the setup check, the time picker and the shortcut guide. Installs nothing.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fakeDevOps, launch, sandbox } from './harness.mjs'
const box = sandbox(), a = await launch(box, { shortcuts: { open: '', format: '', unescape: '', todo: '', note: '' } }), p = a.page
const setKeys = (s) => p.evaluate((s) => window.zen.call('getSettings', []).then((r) => window.zen.call('saveSettings', [{ ...r.ok.settings, shortcuts: { ...r.ok.settings.shortcuts, ...s } }])), s)
await setKeys({ format: 'Ctrl+Alt+Shift+F11, F11', note: 'Ctrl+Alt+Shift+F12' })
await a.go('JSON'); await p.getByText('You never need to paste here').waitFor()
check(await p.locator('.anywhere kbd').allInnerTexts().then((k) => k.join(' ')) === 'Ctrl Alt Shift F11 F11', 'the JSON page shows your own shortcut'); await a.shot('json-learn')
await p.locator('.cm-content').click(); await p.keyboard.type('{"a":1}'); await p.getByText('You never need to paste here').waitFor({ state: 'detached' }); await a.shot('json-doc')
await a.go('Settings'); await p.getByRole('heading', { name: 'This computer' }).waitFor(); await p.locator('.needs').getByText('Node.js').waitFor({ timeout: 40000 })
check(await p.getByText('Zen Strike does not need it').count() === 1, 'the setup check says Node.js is not required'); await a.shot('settings')
const claude = (path) => p.evaluate((x) => window.zen.call('getSettings', []).then((r) => window.zen.call('saveSettings', [{ ...r.ok.settings, claudePath: x }])).then(() => window.zen.call('testClaude', [])), path)
const auto = (await claude('')).ok; for (const bad of [box.home, `"${auto}"`, 'C:\\nowhere\\claude.exe']) if ((await claude(bad)).ok !== auto) check(false, `Claude is not found with ${bad} in Settings`)
check(!!auto, 'a folder or a wrong path in Settings no longer stops Claude'); check(/is not Claude Code/.test((await claude(process.env.ComSpec)).error ?? ''), 'another program is not taken for Claude'); await claude(box.home); await p.waitForTimeout(800)
const time = p.getByRole('button', { name: 'Card time' }); await time.scrollIntoViewIfNeeded(); await time.click()
await p.getByRole('group', { name: 'Hour' }).getByRole('button', { name: '9', exact: true }).click(); await p.getByRole('group', { name: 'Minute' }).getByRole('button', { name: '15' }).click()
const am = p.getByRole('button', { name: 'AM', exact: true }); if (await am.count()) await am.click(); await p.waitForTimeout(300); await a.shot('picker'); await p.getByRole('button', { name: 'Set time' }).click(); await p.waitForTimeout(300)
const saved = () => JSON.parse(readFileSync(join(box.data, 'settings.json'), 'utf8')).daily.time
check(saved() === '09:15', `the picker sets the time (${saved()})`)
await time.click(); await p.getByLabel('Card time, typed').fill('5:50 pm'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); check(saved() === '09:15', 'Escape keeps the old time')
await p.evaluate(() => window.zen.call('addNote', ['Attended 30 min meeting with BA'])); await p.evaluate(() => window.zen.call('addNote', ['   ']))
const notes = JSON.parse(readFileSync(join(box.data, 'notes.json'), 'utf8')); check(notes.length === 1 && notes[0].text === 'Attended 30 min meeting with BA', 'a note is stored, an empty one is not')
check((await p.evaluate(() => window.zen.call('installTool', ['evil & calc']))).error === 'Not allowed', 'only the listed programs can be installed')
// A server without our custom fields, as most teams have.
const ado = await fakeDevOps({ custom: false }); ado.add(41001, 'User Story', 'A story'); ado.add(80000, 'Task', 'Older loose task')
await p.evaluate(([url, ws]) => window.zen.call('getSettings', []).then((r) => window.zen.call('saveSettings', [{ ...r.ok.settings, daily: { ...r.ok.settings.daily, startTime: '00:00', url, project: 'Zen', workspace: ws } }])).then(() => window.zen.call('savePat', ['fake-token'])), [ado.url, box.ws])
await a.go('Daily log'); await p.getByRole('button', { name: 'Run now' }).click(); await p.getByText('Is this').or(p.getByRole('button', { name: 'Add a task' })).first().waitFor({ timeout: 150000 })
await p.waitForFunction(() => !document.querySelector('fieldset')?.disabled); while (await p.locator('.task').count()) await p.getByRole('button', { name: /^Remove / }).first().click()
await p.getByRole('button', { name: 'Add a task' }).click(); await p.getByLabel('Title').fill('Attended stand-up'); await p.waitForTimeout(200); await p.getByRole('button', { name: 'Yes, log this task' }).click(); await p.getByText('Today is logged').waitFor({ timeout: 20000 })
check(ado.log.length === 1 && !Object.keys(ado.log[0].fields).some((k) => k.startsWith('Custom.')) && ado.log[0].states.at(-1) === 'Closed', 'works on a DevOps server without the custom fields'); ado.close()
await a.go('Home'); await a.shot('home')
if (process.env.SHOTS) for (const [h, width, height] of [['popup-note', 600, 168], ['popup-hint', 420, 58]]) {
  await p.setViewportSize({ width, height }); await p.goto(`${p.url().split(/[?#]/)[0]}?theme=dark&look=glass&opening=0&${h}#${h}`); await p.waitForTimeout(500)
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('hint', 'L|format the selected JSON'))); await p.waitForTimeout(200); await a.shot(h)
}
check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close()
