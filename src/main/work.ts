import { execFile } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { typed } from '../shared/chats'
import { dayKey } from '../shared/schedule'
import { CLAUDE_HOME } from './store'

export interface Work {
  prompts: string[]
  /** The prompts that were slash commands. A loose number in one is most likely a work item. */
  commands: string[]
  /** Per chat its title and Claude's last answer of the day. */
  chats: string[]
  commits: string[]
  /** Files changed that day and not committed. Names only. */
  changed: string[]
  worklog: string[]
}

const run = (file: string, args: string[]) => new Promise<string>((ok) =>
  execFile(file, args, { windowsHide: true, timeout: 60_000, maxBuffer: 8e6 }, (e, out) => ok(e ? '' : String(out).trim())))

export const slugOf = (path: string) => path.replace(/[^A-Za-z0-9]/g, '-')

const inside = (child: string, parent: string) => {
  const c = resolve(child).toLowerCase(), p = resolve(parent).toLowerCase()
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}

async function prompts(workspace: string, day: string): Promise<Pick<Work, 'prompts' | 'commands' | 'chats'>> {
  const root = join(CLAUDE_HOME, 'projects')
  const slug = slugOf(resolve(workspace)).toLowerCase()
  const start = new Date(`${day}T00:00:00`).getTime()
  const dirs = (await readdir(root).catch(() => [])).filter((d) => d.toLowerCase() === slug || d.toLowerCase().startsWith(slug + '-'))
  const found: { at: number; text: string; command: boolean }[] = [], chats: { at: number; text: string }[] = []
  await Promise.all(dirs.map(async (d) => {
    for (const f of (await readdir(join(root, d)).catch(() => [])).filter((x) => x.endsWith('.jsonl'))) {
      const file = join(root, d, f)
      if ((await stat(file)).mtimeMs < start) continue
      let title = '', answer = '', last = 0, asked = 0
      for await (const line of createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
        if (!/"type":\s*"(user|text|ai-title)"/.test(line)) continue
        let m: any
        try { m = JSON.parse(line) } catch { continue }
        if (m.type === 'ai-title') { title = String(m.aiTitle ?? ''); continue }
        if (!['user', 'assistant'].includes(m.type) || m.isMeta || m.isSidechain || !m.timestamp || (m.cwd && !inside(m.cwd, workspace))) continue
        const at = new Date(m.timestamp)
        if (dayKey(at) !== day) continue
        const c = m.message?.content
        const raw = typeof c === 'string' ? c : (Array.isArray(c) ? c : []).filter((x) => x?.type === 'text').map((x) => x.text).join(' ')
        if (m.type === 'assistant') {
          const said = String(raw).replace(/\s+/g, ' ').trim()
          if (said && !m.isApiErrorMessage && at.getTime() >= last) { answer = said; last = at.getTime() }
          continue
        }
        const t = typed(String(raw))
        if (!t) continue
        asked = Math.max(asked, at.getTime())
        found.push({ at: at.getTime(), text: `${at.toTimeString().slice(0, 5)}  ${t.text.slice(0, 300)}`, command: t.command })
      }
      if (asked && (title || answer)) chats.push({ at: asked, text: [title, answer.slice(0, 500)].filter(Boolean).join(': ') })
    }
  }))
  found.sort((a, b) => a.at - b.at)
  return { prompts: found.map((x) => x.text), commands: found.filter((x) => x.command).map((x) => x.text), chats: chats.sort((a, b) => a.at - b.at).map((x) => x.text) }
}

async function repos(workspace: string): Promise<string[]> {
  const subs = (await readdir(workspace, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => join(workspace, d.name))
  return [workspace, ...subs].filter((r) => existsSync(join(r, '.git')))
}

async function commits(workspace: string, day: string): Promise<string[]> {
  const logs = await Promise.all((await repos(workspace)).map(async (r) => {
    const who = await run('git', ['-C', r, 'config', 'user.email'])
    if (!who) return []
    const log = await run('git', ['-C', r, 'log', '--all', `--since=${day} 00:00`, `--until=${day} 23:59`, '--fixed-strings', `--author=${who}`, '--format=%ad %h %s', '--date=format:%H:%M'])
    return log ? log.split('\n').slice(0, 30).map((l) => `${basename(r)}: ${l}`) : []
  }))
  return logs.flat()
}

/** Work that is not committed yet. The time a file was last saved tells which day it belongs to. */
async function changed(workspace: string, day: string): Promise<string[]> {
  const lists = await Promise.all((await repos(workspace)).map(async (r) => {
    // Without these locks a commit the developer makes at the same moment cannot fail.
    const [edited, added] = await Promise.all([['diff', '--name-only', '-z', 'HEAD'], ['ls-files', '--others', '--exclude-standard', '-z']].map((a) => run('git', ['-C', r, '--no-optional-locks', ...a])))
    const files = [...new Set(`${edited}\0${added}`.split('\0').filter(Boolean))].slice(0, 2000)
    const mine = await Promise.all(files.map(async (f) => { const s = await stat(join(r, f)).catch(() => null); return s?.isFile() && dayKey(s.mtime) === day ? f : '' }))
    return mine.filter(Boolean).slice(0, 30).map((f) => `${basename(r)}: ${f}`)
  }))
  return lists.flat()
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
  const [p, c, f, w] = await Promise.all([prompts(workspace, day), commits(workspace, day), changed(workspace, day), worklog(workspace, day)])
  return { ...p, commits: c, changed: f, worklog: w }
}
