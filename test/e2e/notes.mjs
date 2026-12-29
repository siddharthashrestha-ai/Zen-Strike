// Notes that name a story. One draft uses Claude.
import { check, fakeDevOps, launch, sandbox } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(); ado.add(78938, 'User Story', 'Shift swap approvals'); ado.add(41001, 'User Story', 'Payroll rounding'); ado.add(41002, 'Bug', 'Export drops the last row'); ado.add(80000, 'Task', 'Older loose task')
const a = await launch(box, { daily: { enabled: false, time: '00:00', windowMinutes: 1, days: [1], dayHours: 7.5, url: ado.url, project: 'Zen', workspace: box.ws } }), p = a.page, call = (n, ...x) => p.evaluate(([n, x]) => window.zen.call(n, x), [n, x])
await call('savePat', 'fake-token')
for (const n of ['meeting with Sam on user story id 78938', 'worked on rounding 41001 for 4 hours', 'helped QA for 1 hour, bug no. 41002', 'attended daily stand-up for 30 minutes', 'discussion with Ana about user story id 99999']) await call('addNote', n)
await p.reload(); await p.waitForSelector('nav'); await a.go('Daily log'); await p.getByRole('button', { name: 'Run now' }).click(); await p.locator('fieldset:not([disabled]) .task').first().waitFor({ timeout: 150000 })
const s = (await call('daily')).ok, of = (re) => s.plan.find((t) => re.test(t.title)); console.log(s.plan.map((t) => `     ${t.hours} h  ${t.title}  -> ${t.parent ?? 'no story'} (${t.group})`).join('\n')); await a.shot('notes')
check(of(/Sam/)?.parent === 78938, 'a meeting goes under the story its note names'); check(of(/rounding/i)?.parent === 41001, 'a loose number works too'); check(of(/QA/)?.parent === 41002, 'and so does a bug')
check(of(/stand-?up/i)?.parent === null, 'a note without a number gets no story'); check(of(/Ana/)?.parent === null && /99999/.test(s.chat.map((c) => c.text).join(' ')), 'a number that does not exist is reported, not used')
await p.getByRole('button', { name: /^Yes, log/ }).click(); await p.getByText('Today is logged').waitFor({ timeout: 30000 })
const made = ado.log.find((w) => /Sam/.test(w.fields['System.Title'])); check(made.relations.some((r) => /Hierarchy-Reverse/.test(r.rel) && /78938$/.test(r.url)) && made.states.at(-1) === 'Closed', 'DevOps has the meeting as a child of that story')
check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`); await a.app.close(); ado.close()
