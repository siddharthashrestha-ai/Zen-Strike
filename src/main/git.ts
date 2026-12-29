import { spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isRemote } from '../shared/fix'
import { dataPath } from './store'

/** Runs git without a shell, so names from the server can never become commands. */
export function git(dir: string, args: string[], o: { input?: Buffer; env?: NodeJS.ProcessEnv; timeout?: number } = {}): Promise<Buffer> {
  return new Promise((ok, no) => {
    const p = spawn('git', ['-C', dir, ...args], { windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...o.env } })
    const out: Buffer[] = [], err: Buffer[] = []
    let late = false
    const timer = setTimeout(() => { late = true; p.kill() }, o.timeout ?? 60_000)
    p.stdout.on('data', (d) => out.push(d))
    p.stderr.on('data', (d) => err.push(d))
    p.stdin.on('error', () => {})
    p.on('error', (e) => { clearTimeout(timer); no(new Error(`Git could not start: ${e.message}`)) })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return ok(Buffer.concat(out))
      no(new Error(late ? `Git took too long to ${args[0]}.` : `Git could not ${args[0]}: ${Buffer.concat(err).toString('utf8').trim().replace(/\/\/[^/@\s]+@/g, '//').slice(-600) || `code ${code}`}`))
    })
    p.stdin.end(o.input)
  })
}
export const gitText = async (dir: string, args: string[], o = {}) => (await git(dir, args, o)).toString('utf8').trim()

export async function findRepo(workspace: string, server: string, repo: string): Promise<string> {
  const dirs = [workspace, ...(await readdir(workspace, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => join(workspace, d.name))].filter((d) => existsSync(join(d, '.git')))
  for (const d of dirs) if (isRemote(await gitText(d, ['config', '--get', 'remote.origin.url']).catch(() => ''), server, repo)) return d
  throw new Error(`I could not find ${repo} in ${workspace}. Clone it there, or fix the workspace folder in Settings.`)
}

/** Downloads branches without touching the developer's own branches, files or FETCH_HEAD. */
export async function fetchHeads(dir: string, refs: string[]): Promise<string[]> {
  const names = refs.map(() => `refs/zen-strike/${randomUUID()}`)
  await git(dir, ['fetch', '--no-tags', '--no-write-fetch-head', 'origin', ...refs.map((r, i) => `+${r}:${names[i]}`)], { timeout: 240_000 })
  try { return await Promise.all(names.map((n) => gitText(dir, ['rev-parse', `${n}^{commit}`]))) } finally {
    for (const n of names) await git(dir, ['update-ref', '-d', n]).catch(() => {})
  }
}

/** Builds a commit straight in git's database. The checked-out files, branch and staged changes are not involved. */
export async function commitFiles(dir: string, base: string, files: Map<string, Buffer>, message: string): Promise<string> {
  const index = dataPath(`index-${randomUUID()}`), env = { GIT_INDEX_FILE: index }
  try {
    await git(dir, ['read-tree', base], { env })
    for (const [path, data] of files) {
      const mode = (await gitText(dir, ['ls-tree', base, '--', path])).split(' ')[0]
      if (!/^100(644|755)$/.test(mode)) throw new Error(`${path} is not an ordinary file.`)
      const blob = await gitText(dir, ['hash-object', '-w', '--stdin'], { input: data })
      await git(dir, ['update-index', '--cacheinfo', `${mode},${blob},${path}`], { env })
    }
    const tree = await gitText(dir, ['write-tree'], { env })
    return await gitText(dir, ['commit-tree', tree, '-p', base, '-F', '-'], { input: Buffer.from(message) })
  } finally { rmSync(index, { force: true }); rmSync(`${index}.lock`, { force: true }) }
}
