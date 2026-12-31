// Runs the built app against throwaway data. Nothing here reads the real Claude folder or real DevOps.
import { _electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const pad = (n) => String(n).padStart(2, '0')
const now = new Date()
export const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
export const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) process.exitCode = 1 }
export const write = (p, t) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, t) }

export function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'zen-e2e-'))
  const ws = join(dir, 'ws'), home = join(dir, 'claude'), data = join(dir, 'data')
  for (const d of [ws, home, data]) mkdirSync(d, { recursive: true })
  return { dir, ws, home, data }
}

export async function launch(box, settings = {}, args = []) {
  write(join(box.data, 'settings.json'), JSON.stringify({ shortcuts: { open: '', format: '', unescape: '', todo: '', note: '' }, ...settings, ...(settings.daily && { daily: { startTime: '00:00', ...settings.daily } }) }))
  const app = await _electron.launch({ ...(process.env.ZEN_EXE ? { executablePath: resolve(process.env.ZEN_EXE), args } : { args: [resolve('.'), ...args] }), env: { ...process.env, ZEN_STRIKE_DATA: box.data, ZEN_CLAUDE_HOME: box.home } })
  let page = await app.firstWindow({ timeout: 90000 })
  // The end-of-day card can open before the main window on a slow start.
  const isMain = (w) => /^file:/.test(w.url()) && !w.url().includes('#popup')
  if (!args.includes('--boot')) for (let i = 0; i < 100 && !isMain(page); i++) { page = app.windows().find(isMain) ?? page; await new Promise((r) => setTimeout(r, 100)) }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.waitForSelector('nav, .popup, .quick')
  return { app, page, errors, go: (n) => page.getByRole('navigation').getByRole('button', { name: n }).click(), shot: (n) => page.screenshot({ path: join(process.env.SHOTS || box.dir, `${n}.png`) }).catch((e) => console.log(`     no picture of ${n}: ${e.message.split('\n')[0]}`)) }
}
export const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe' })

/** Enough of the Azure DevOps API to prove links, fields, state order and duplicate handling. */
export async function fakeDevOps({ custom = true } = {}) {
  const items = new Map(), log = []
  let next = 90001
  const base = () => `http://127.0.0.1:${srv.address().port}/Coll`
  const add = (id, type, title, extra = {}) => items.set(id, { id, rev: 1, url: `${base()}/_apis/wit/workItems/${id}`, relations: [], states: ['New'], fields: { 'System.WorkItemType': type, 'System.Title': title, 'System.State': 'Active', 'System.AreaPath': 'Zen\\Team', 'System.IterationPath': 'Zen\\S1', 'System.CreatedDate': '2026-12-01T00:00:00Z', 'System.AssignedTo': { uniqueName: 'dev@example.test' }, ...extra } })
  const srv = createServer((q, r) => {
    let body = ''
    q.on('data', (d) => (body += d)).on('end', () => {
      const u = new URL(q.url, 'http://x'), send = (c, o) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)) }
      if (q.headers.authorization !== 'Basic ' + Buffer.from(':fake-token').toString('base64')) return send(401, {})
      const id = Number(/workitems\/(\d+)/i.exec(u.pathname)?.[1])
      if (u.pathname.endsWith('/connectionData')) return send(200, { authenticatedUser: { providerDisplayName: 'Test Dev' } })
      if (u.pathname.endsWith('/wit/fields')) return send(200, { value: custom ? [{ referenceName: 'Custom.DevTaskGroup' }, { referenceName: 'Custom.TaskCategory' }] : [] })
      if (!custom && /Custom\./.test(body + u.search)) return send(400, { message: 'TF51535: Cannot find field Custom.DevTaskGroup.' })
      if (u.pathname.endsWith('/wiql')) {
        const days = Number(/@Today-(\d+)/.exec(JSON.parse(body).query)[1])
        return send(200, { workItems: [...items.values()].filter((w) => w.fields['System.WorkItemType'] === 'Task' && (days > 0 || w.today)).map((w) => ({ id: w.id })) })
      }
      if (q.method === 'POST') {
        const w = { id: next++, rev: 1, relations: [], states: ['New'], today: true, fields: { 'System.WorkItemType': 'Task', 'System.State': 'New', 'System.CreatedDate': new Date().toISOString() } }
        w.url = `${base()}/_apis/wit/workItems/${w.id}`
        for (const o of JSON.parse(body)) if (o.path === '/relations/-') w.relations.push(o.value); else w.fields[o.path.slice(8)] = o.value
        if (/server error/i.test(w.fields['System.Title'])) return send(500, { message: 'Simulated failure' })
        items.set(w.id, w); log.push(w)
        return send(200, w)
      }
      if (q.method === 'PATCH') {
        const w = items.get(id), ops = JSON.parse(body), seen = ops.find((o) => o.op === 'test')
        if (seen && seen.value !== w.rev) return send(412, { message: 'Revision mismatch' })
        for (const o of ops) if (o.op === 'add') { const k = o.path.slice(8); w.fields[k] = o.value; if (k === 'System.State') w.states.push(o.value) }
        w.rev++
        return send(200, w)
      }
      if (id) return items.has(id) ? send(200, items.get(id)) : send(404, { message: 'Work item does not exist' })
      send(200, { value: (u.searchParams.get('ids') ?? '').split(',').filter(Boolean).map((i) => items.get(Number(i))).filter(Boolean) })
    })
  })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  return { url: `${base()}/Zen`, items, add, log, close: () => srv.close() }
}
