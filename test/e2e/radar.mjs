import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, launch, sandbox } from './harness.mjs'
const me = 'me-id', day = (n) => new Date(Date.now() - n * 864e5).toISOString(), calls = []
let scopes = [], extra = false
const pr = (id, title, by, o = {}) => ({ pullRequestId: id, title, createdBy: { id: by, displayName: by === me ? 'Me' : 'Asha' }, creationDate: day(2), repository: { id: 'repo-1', name: 'Zen UI' }, targetRefName: 'refs/heads/main', mergeStatus: 'succeeded', reviewers: [], ...o })
const rev = (vote, o = {}) => ({ id: me, displayName: 'Me', vote, ...o })
const srv = createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname, s = u.searchParams, send = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
  calls.push(q.method)
  if (p.endsWith('connectionData')) return send({ authenticatedUser: { id: me, providerDisplayName: 'Me' } })
  if (p.includes('/git/') && !scopes.includes('code')) return send({}, 401)
  if (p.includes('/build/') && !scopes.includes('build')) return send({}, 401)
  if (p.endsWith('/threads')) return send({ value: p.includes('/22/') ? [{ status: 'active', comments: [{ commentType: 'text' }] }, { status: 'active', comments: [{ commentType: 'system' }] }, { status: 'fixed', comments: [{ commentType: 'text' }] }] : [] })
  if (p.endsWith('/pullrequests') && s.has('searchCriteria.creatorId')) return send({ value: [pr(21, 'Broken build', me), pr(22, 'Has comments', me), pr(23, 'Has conflicts', me, { mergeStatus: 'conflicts' }), pr(24, 'All good', me, { reviewers: [{ id: 'x', displayName: 'Asha', vote: 10 }] })] })
  if (p.endsWith('/pullrequests')) return send({ value: [pr(11, 'Please review', 'asha', { reviewers: [rev(0, { isRequired: true })] }), pr(12, 'Already approved', 'asha', { reviewers: [rev(10)] }), pr(13, 'Still a draft', 'asha', { isDraft: true, reviewers: [rev(0)] }), pr(21, 'Broken build', me, { reviewers: [rev(0)] }), ...(extra ? [pr(14, 'Brand new', 'asha', { reviewers: [rev(0)] })] : [])] })
  const b = (id, def, result, branch) => ({ id, status: 'completed', result, sourceBranch: branch, queueTime: day(0), finishTime: day(0), definition: { id: def, name: `Pipeline ${def}` } })
  if (s.get('branchName')) return send({ value: s.get('branchName') === 'refs/pull/21/merge' ? [b(5, 1, 'failed', 'x')] : [] })
  if (s.get('requestedFor') === me) return send({ value: [b(9, 1, 'failed', 'refs/heads/feature'), b(8, 2, 'succeeded', 'refs/heads/main'), b(7, 2, 'failed', 'refs/heads/main'), b(6, 1, 'failed', 'refs/pull/21/merge')] })
  send({}, 404)
})
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
const box = sandbox(), url = `http://127.0.0.1:${srv.address().port}/Coll/Zen`
const { app, page, go, shot, errors } = await launch(box, { daily: { url, project: 'Zen', workspace: box.ws }, radar: { notify: false } })
await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click(); await page.getByLabel('Personal access token').fill('fake'); await page.getByRole('button', { name: 'Save token' }).click(); await page.getByText('A token is saved.').waitFor()
await go('PR radar')
const again = async () => { const n = page.getByRole('button', { name: 'Check now' }); await n.waitFor(); await n.click(); await n.waitFor(); await page.waitForTimeout(150) }
await again(); check(await page.getByText('cannot read Code. In DevOps').count() === 1, 'a Work Items only token says exactly what to add')
scopes = ['code']; await again(); check(await page.getByText('cannot read Build. In DevOps').count() === 1 && await page.getByText('Please review').count() === 1, 'pull requests still show without Build access')
scopes = ['code', 'build']; await again()
const rows = await page.locator('.radar li').evaluateAll((l) => l.map((x) => `${x.querySelector('b').textContent}: ${x.querySelector('em').textContent}`))
check(JSON.stringify(rows) === JSON.stringify(['Please review: Required', 'Broken build: Build failed', 'Has comments: 1 open comment', 'Has conflicts: Fix merge conflicts', 'All good: Approved by 1', 'Pipeline 1: Failed']), `shows only what matters, in order ${rows.join(' | ')}`)
check(await page.locator('nav .count').innerText() === '5', 'menu badge counts what needs you')
await shot('radar')
extra = true; await again(); check(JSON.parse(readFileSync(join(box.data, 'radar.json'), 'utf8')).seen.includes('pr:review:14'), 'a new review is picked up and remembered')
check(calls.every((m) => m === 'GET'), 'the radar only ever reads')
const bad = await page.evaluate(() => window.zen.call('openDevOps', ['https://evil.example/x'])); check(/not on your DevOps/.test(bad.error), 'refuses links to other sites')
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await app.close(); srv.close()
