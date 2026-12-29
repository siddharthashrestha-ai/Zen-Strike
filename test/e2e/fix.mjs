// Run with no argument for the push flow, or "local" for writing into the open folder.
// Real git and the real Claude login, with an invented repo and a fake DevOps server.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { check, git, launch, sandbox, write } from './harness.mjs'
const local = process.argv[2] === 'local'
const box = sandbox(), ui = join(box.ws, 'UI'), bare = join(box.dir, 'server.git'), out = (...a) => execFileSync('git', ['-C', ui, ...a]).toString().trim()
const code = 'export class Pay {\r\n  total(items: { hours: number }[] | null): number {\r\n    let sum = 0;\r\n    for (const i of items) {\r\n      sum += i.hours;\r\n    }\r\n    return sum;\r\n  }\r\n}\r\n'
const srv = createServer((q, r) => {
  let body = ''
  q.on('data', (d) => (body += d)).on('end', () => {
    const p = new URL(q.url, 'http://x').pathname, send = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
    if (p.endsWith('connectionData')) return send({ authenticatedUser: { id: 'me', providerDisplayName: 'Me' } })
    if (q.method === 'PATCH') { patches.push({ type: q.headers['content-type'], ...JSON.parse(body) }); if (!canWrite) return send({}, 403); Object.assign(pr, JSON.parse(body)); return send(pr) }
    if (p.endsWith('/threads')) return send({ value: threads })
    if (p.endsWith('/workitems') && p.includes('pullRequests')) return send({ value: [{ id: '41003' }] })
    if (p.endsWith('/workitems')) return send({ value: [{ id: 41003, fields: { 'System.WorkItemType': 'Bug', 'System.Title': 'Payroll total crashes when there are no items' } }] })
    if (/pullrequests\/\d+$/i.test(p)) return send(pr)
    if (p.endsWith('/pullrequests')) return send({ value: new URL(q.url, 'http://x').searchParams.has('searchCriteria.creatorId') ? [pr] : [] })
    send({ value: [] })
  })
})
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
const root = `http://127.0.0.1:${srv.address().port}/Coll/Zen`, bot = { id: 'bot' }, patches = []
let canWrite = false
const pr = { pullRequestId: 77, status: 'active', title: 'changes', description: '', createdBy: { id: 'me', displayName: 'Me' }, creationDate: new Date().toISOString(), repository: { id: 'r', name: 'UI' }, sourceRefName: 'refs/heads/me/pay fix'.replace(' ', '-'), targetRefName: 'refs/heads/main', mergeStatus: 'succeeded', reviewers: [] }
const threads = [
  { id: 1, status: 'active', comments: [{ author: bot, content: '## Zen-AI-PR-Reviewer — WARN\n### Findings\n- **[Major]** [PR] Missing work-item context: the title or description must name the work item(s), and the description must say what changed.\n  - **Fix:** Add the work-item id to the title and a short description of the change.' }] },
  { id: 2, status: 'active', threadContext: { filePath: '/src/pay.ts', rightFileStart: { line: 4 } }, comments: [{ author: bot, content: '**[Critical]** `items` can be null, so this loop crashes. Return 0 when it is null.' }] }]
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
write(join(ui, 'readme.md'), 'x\n'); git(box.ws, 'init', '-q', '-b', 'main', 'UI')
for (const [k, v] of [['user.email', 'dev@example.test'], ['user.name', 'Dev'], ['core.autocrlf', 'false'], [`url.${bare.replaceAll('\\', '/')}.insteadOf`, `${root}/_git/UI`]]) git(ui, 'config', k, v)
git(ui, 'remote', 'add', 'origin', `${root}/_git/UI`); git(ui, 'add', '.'); git(ui, 'commit', '-qm', 'start'); git(ui, 'push', '-q', 'origin', 'main')
git(ui, 'checkout', '-qb', 'me/pay-fix'); write(join(ui, 'src', 'pay.ts'), code); git(ui, 'add', '.'); git(ui, 'commit', '-qm', 'pay total'); git(ui, 'push', '-q', 'origin', 'me/pay-fix')
// The developer has moved on: another branch, with an unfinished edit.
if (!local) { git(ui, 'checkout', '-q', 'main'); write(join(ui, 'readme.md'), 'unfinished\n') }

const settings = { daily: { url: root, project: 'Zen', workspace: box.ws }, radar: { notify: false } }
let { app, page, go, shot, errors } = await launch(box, settings)
await go('Settings'); await page.getByLabel('Personal access token').fill('fake'); await page.getByRole('button', { name: 'Save token' }).click(); await page.getByText('A token is saved.').waitFor()
await go('PR radar'); await page.getByRole('button', { name: 'Check now' }).click(); await page.getByRole('button', { name: 'Fix with Claude' }).click()
const asked = Date.now()
await page.locator('.fixes article').first().waitFor({ timeout: 150000 }).catch(async (e) => { console.log('on screen:', await page.locator('main').innerText()); throw e })
console.log(`     Claude took ${Math.round((Date.now() - asked) / 1000)} s`)
if (!local) {
const title = page.getByLabel('Title'), start = out('rev-parse', 'origin/me/pay-fix')
check((await title.inputValue()).includes('41003'), `drafts a title with the linked bug: ${await title.inputValue()}`)
check(await page.locator('.fixes pre .add').count() > 0 && await page.getByText('src/pay.ts, line').count() > 0, 'shows the code fix as before and after')
check(patches.length === 0 && execFileSync('git', ['-C', bare, 'rev-parse', 'me/pay-fix']).toString().trim() === start, 'nothing is changed before approval')
check(await page.getByRole('button', { name: /^Commit and push/ }).isDisabled(), 'push needs an approved fix')
await shot('fix'); await page.locator('.fixes figure').first().scrollIntoViewIfNeeded(); await shot('fix-code')
await title.fill('Bug 41003: Handle payroll with no items')
await page.getByRole('button', { name: 'Update pull request' }).click(); await page.getByText('tick Code (Read & write)').waitFor(); check(pr.title === 'changes', 'a read-only token explains what to tick')
canWrite = true; await page.getByRole('button', { name: 'Update pull request' }).click(); await page.getByText('The title and description are updated.').waitFor()
check(pr.title === 'Bug 41003: Handle payroll with no items' && pr.description.length > 10 && patches.at(-1).type === 'application/json', 'saves exactly the title on screen')
const place = async () => { const b = await page.getByLabel('Ask for a change').boundingBox(); return `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.height)}` }, before = await place()
await page.getByLabel('Ask for a change').fill('add the comment "// no items, nothing to pay" on the line above the null check'); await page.keyboard.press('Enter'); await page.getByText('Claude is working on the fixes').waitFor(); const during = await place()
await page.getByRole('button', { name: 'PR Radar' }).last().click(); await page.getByText('Claude is working', { exact: true }).waitFor(); check(true, 'you can leave while Claude works'); await page.getByRole('button', { name: 'Claude is working' }).click()
await page.locator('.fixes pre', { hasText: 'nothing to pay' }).waitFor({ timeout: 75000 }); check(true, 'chat revises the fix')
check(before === during && before === await place(), `the chat box never moves (${before} / ${during} / ${await place()})`); await shot('fix-chat')
const seen = await page.locator('.fixes .list').innerText(), talk = await page.locator('.chat').innerText()
await go('Home'); await go('PR Radar'); await page.getByRole('button', { name: 'Open fixes' }).click(); await page.locator('.fixes article').first().waitFor()
check(await page.locator('.fixes .list').innerText() === seen && await page.locator('.chat').innerText() === talk && talk.includes('nothing to pay'), 'fixes and chat are still there after leaving')
await page.getByRole('button', { name: 'Approve this fix' }).first().click(); await page.getByRole('button', { name: /^Commit and push/ }).click(); await page.getByText('Pushed commit').waitFor({ timeout: 30000 })
const at = (f) => execFileSync('git', ['-C', bare, 'show', `me/pay-fix:${f}`]).toString(), fixed = at('src/pay.ts')
check(fixed.includes('nothing to pay') && !/[^\r]\n/.test(fixed) && at('readme.md') === 'x\n', 'pushes the fix, keeps line endings, leaves other files out')
check(execFileSync('git', ['-C', bare, 'rev-parse', 'me/pay-fix~1']).toString().trim() === start, 'adds one commit on top of the branch')
check(out('branch', '--show-current') === 'main' && readFileSync(join(ui, 'readme.md'), 'utf8') === 'unfinished\n' && out('status', '--porcelain') === 'M readme.md' && !existsSync(join(ui, 'src', 'pay.ts')) && out('for-each-ref', 'refs/zen-strike') === '', 'your branch, files and unfinished edit are untouched')
execFileSync(process.execPath, ['--input-type=module', '-e', `const f=${fixed.includes('null') || true} ? (await import('data:text/javascript,' + encodeURIComponent(${JSON.stringify(fixed)}.replace(/: \\{ hours: number \\}\\[\\] \\| null\\): number/, ')')))) : 0; const p=new f.Pay(); if (p.total(null)!==0||p.total([{hours:2},{hours:3}])!==5) process.exit(1)`]); check(true, 'the fixed code runs and gives the right answers')

} else {
  const seen = await page.locator('.fixes pre').allInnerTexts(), talk = await page.locator('.chat').innerText()
  await app.close(); ({ app, page, go, shot, errors } = await launch(box, settings))
  await go('PR Radar'); await page.getByRole('button', { name: 'Check now' }).click(); await page.getByRole('button', { name: 'Open fixes' }).click()
  await page.getByRole('button', { name: 'Approve this fix' }).first().and(page.locator(':enabled')).waitFor({ timeout: 20000 })
  check(JSON.stringify(await page.locator('.fixes pre').allInnerTexts()) === JSON.stringify(seen) && await page.locator('.chat').innerText() === talk, 'fixes and chat survive a restart')
  const file = join(ui, 'src', 'pay.ts'), put = page.getByRole('button', { name: 'Put in my files' }), head = out('rev-parse', 'HEAD')
  write(file, code + '// mine\r\n')
  await page.getByRole('button', { name: 'Approve this fix' }).first().click(); await put.click(); await page.getByText('changes you have not committed').waitFor()
  check(readFileSync(file, 'utf8') === code + '// mine\r\n', 'refuses to write over uncommitted work')
  write(file, code); await put.click(); await page.getByText('Nothing is committed.').waitFor()
  const now = readFileSync(file, 'utf8')
  check(now !== code && !/[^\r]\n/.test(now) && out('status', '--porcelain') === 'M src/pay.ts' && out('rev-parse', 'HEAD') === head, 'writes the fix into the open folder, uncommitted, with line endings kept')
  check(execFileSync('git', ['-C', bare, 'rev-parse', 'me/pay-fix']).toString().trim() === head, 'and pushes nothing')
}
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await app.close(); srv.close()
