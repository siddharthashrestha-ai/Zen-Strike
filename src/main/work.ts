import { execFile } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { dayKey } from '../shared/schedule'
import { CLAUDE_HOME } from './store'

export interface Work { prompts: string[]; commits: string[]; worklog: string[] }

const run = (file: string, args: string[]) => new Promise<string>((ok) =>
  execFile(file, args, { windowsHide: true, timeout: 60_000, maxBuffer: 8e6 }, (e, out) => ok(e ? '' : String(out).trim())))

export const slugOf = (path: string) => path.replace(/[^A-Za-z0-9]/g, '-')

const inside = (child: string, parent: string) => {
  const c = resolve(child).toLowerCase(), p = resolve(parent).toLowerCase()
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}

async function prompts(workspace: string, day: string): Promise<string[]> {
  const root = join(CLAUDE_HOME, 'projects')
  const slug = slugOf(resolve(workspace)).toLowerCase()
  const start = new Date(`${day}T00:00:00`).getTime()
  const dirs = (await readdir(root).catch(() => [])).filter((d) => d.toLowerCase() === slug || d.toLowerCase().startsWith(slug + '-'))
  const found: { at: number; text: string }[] = []
  await Promise.all(dirs.map(async (d) => {
    for (const f of (await readdir(join(root, d)).catch(() => [])).filter((x) => x.endsWith('.jsonl'))) {
      const file = join(root, d, f)
      if ((await stat(file)).mtimeMs < start) continue
      for await (const line of createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
        if (!line.includes('"user"')) continue
        let m: any
        try { m = JSON.parse(line) } catch { continue }
        if (m.type !== 'user' || m.isMeta || m.isSidechain || !m.timestamp || (m.cwd && !inside(m.cwd, workspace))) continue
        const at = new Date(m.timestamp)
        if (dayKey(at) !== day) continue
        const c = m.message?.content
        const raw = typeof c === 'string' ? c : (Array.isArray(c) ? c : []).filter((x) => x?.type === 'text').map((x) => x.text).join(' ')
        const text = String(raw).replace(/<([a-zA-Z_-]+)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim()
        if (!text || /^(\[Request interrupted|Base directory for this skill|Caveat:)/.test(text)) continue
        found.push({ at: at.getTime(), text: `${at.toTimeString().slice(0, 5)}  ${text.slice(0, 300)}` })
      }
    }
  }))
  return found.sort((a, b) => a.at - b.at).map((x) => x.text)
}

async function commits(workspace: string, day: string): Promise<string[]> {
  const subs = (await readdir(workspace, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => join(workspace, d.name))
  const repos = [workspace, ...subs].filter((r) => existsSync(join(r, '.git')))
  const logs = await Promise.all(repos.map(async (r) => {
    const who = await run('git', ['-C', r, 'config', 'user.email'])
    if (!who) return []
    const log = await run('git', ['-C', r, 'log', '--all', `--since=${day} 00:00`, `--until=${day} 23:59`, '--fixed-strings', `--author=${who}`, '--format=%ad %h %s', '--date=format:%H:%M'])
    return log ? log.split('\n').slice(0, 30).map((l) => `${basename(r)}: ${l}`) : []
  }))
  return logs.flat()
}

async function worklog(workspace: string, day: string): Promise<string[]> {
  const out: string[] = []
  for (const n of [`today-${day}.md`, `today-${day}.done.md`, 'now.md']) {
    const p = join(workspace, '.remember', n)
    const s = await stat(p).catch(() => null)
    if (!s || (n === 'now.md' && dayKey(s.mtime) !== day)) continue
    const t = (await readFile(p, 'utf8')).trim()
    if (t) out.push(`--- ${n} ---\n${t}`)
  }
  return out
}

export async function gatherWork(workspace: string, day: string): Promise<Work> {
  if (!workspace || !existsSync(workspace)) throw new Error('Choose your main workspace folder in Settings first.')
  const [p, c, w] = await Promise.all([prompts(workspace, day), commits(workspace, day), worklog(workspace, day)])
  return { prompts: p, commits: c, worklog: w }
}
