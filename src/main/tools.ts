import { execFile, spawn } from 'node:child_process'
import type { ToolState } from '../shared/types'
import { findClaude } from './claude'

const run = (file: string, args: string[], timeout = 20_000) => new Promise<{ ok: boolean; out: string }>((done) =>
  execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4e6 }, (e, out, err) => done({ ok: !e, out: `${out}\n${err}`.trim() })))
const PS = ['-NoProfile', '-NonInteractive', '-Command']

/** Exact package names from Microsoft's winget catalogue. The page can only choose between these. */
const PACKAGES = { claude: 'Anthropic.ClaudeCode', git: 'Git.Git', node: 'OpenJS.NodeJS.LTS' } as const
const PAGES = { claude: 'https://code.claude.com/docs/en/setup', git: 'https://git-scm.com/download/win', node: 'https://nodejs.org/en/download' } as const
export type Tool = keyof typeof PACKAGES
const isTool = (t: string): t is Tool => Object.hasOwn(PACKAGES, t)

/** A program installed a moment ago is on the saved PATH, but not on the one this app started with. */
async function refreshPath() {
  const r = await run('powershell.exe', [...PS, "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"])
  if (!r.ok) return
  const have = new Set((process.env.PATH ?? '').split(';').filter(Boolean))
  for (const p of r.out.split(/[;\r\n]+/)) if (p.trim()) have.add(p.trim())
  process.env.PATH = [...have].join(';')
}

export async function checkTools(): Promise<ToolState> {
  await refreshPath()
  const version = async (exe: string) => { const r = await run(exe, ['--version']); return r.ok ? /\d+(\.\d+)+/.exec(r.out)?.[0] ?? 'installed' : null }
  const claude = await findClaude().catch(() => null)
  const [cv, auth, git, node] = await Promise.all([claude && version(claude), claude && run(claude, ['auth', 'status']), version('git.exe'), version('node.exe')])
  let signedIn = false
  // Only yes or no is kept; the account details in this answer are not used.
  if (auth) try { signedIn = JSON.parse(auth.out.slice(auth.out.indexOf('{'), auth.out.lastIndexOf('}') + 1)).loggedIn === true } catch { signedIn = auth.ok }
  return { claude: cv || null, signedIn, git, node }
}

/** Runs only after the user pressed Install. Windows shows its own permission prompt where one is needed. */
export async function installTool(t: string): Promise<void> {
  if (!isTool(t)) throw new Error('Not allowed')
  if (!(await run('winget.exe', ['--version'])).ok) throw new Error(`Windows' app installer (winget) is not available here. Install it from ${PAGES[t]}, then press Check again.`)
  const r = await run('winget.exe', ['install', '--id', PACKAGES[t], '--exact', '--source', 'winget', '--silent', '--disable-interactivity', '--accept-package-agreements', '--accept-source-agreements'], 15 * 60_000)
  await refreshPath()
  if (!r.ok && !/already installed/i.test(r.out)) throw new Error(`The install did not finish: ${r.out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 3 && !/[█▒]/.test(l)).at(-1)?.slice(0, 200) ?? 'unknown reason'}. You can also install it from ${PAGES[t]}.`)
}

/** Claude's own sign-in, in its own window and the user's browser. Zen Strike never sees the login. */
export async function signInClaude(): Promise<void> {
  const exe = await findClaude()
  spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `start "Sign in to Claude" "${exe}" auth login`], { windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore', detached: true }).unref()
}
