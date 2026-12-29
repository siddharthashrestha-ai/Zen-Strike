import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { shell } from 'electron'
import type { LaunchStep, ProcInfo } from '../shared/types'

const MAX_LOG = 200_000

function cleanEnv() {
  const env: NodeJS.ProcessEnv = { ...process.env, NG_CLI_ANALYTICS: 'false', FORCE_COLOR: '0' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.NODE_OPTIONS
  return env
}

async function vscode(): Promise<string> {
  const known = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe')].find((p) => p && existsSync(p))
  if (known) return known
  const out = await new Promise<string>((ok) => execFile('where.exe', ['code'], { windowsHide: true }, (_e, o) => ok(String(o ?? ''))))
  for (const p of out.split(/\r?\n/).filter(Boolean)) {
    const exe = join(dirname(p), '..', 'Code.exe')
    if (existsSync(exe)) return exe
  }
  throw new Error('VS Code was not found.')
}

export class Launcher {
  private procs = new Map<string, { info: ProcInfo; child?: ChildProcess; log: string }>()
  private runId = 0
  onChange: (p: ProcInfo[]) => void = () => {}
  onLog: (id: string, chunk: string) => void = () => {}

  list = () => [...this.procs.values()].map((p) => p.info)
  log = (id: string) => this.procs.get(id)?.log ?? ''
  runningCount = () => this.list().filter((p) => p.status === 'running').length

  private update(id: string, name: string, patch: Partial<ProcInfo>) {
    const cur = this.procs.get(id) ?? { info: { id, name, status: 'waiting' as const }, log: '' }
    cur.info = { ...cur.info, name, ...patch }
    this.procs.set(id, cur)
    this.onChange(this.list())
    return cur
  }
  private write(id: string, text: string) {
    const p = this.procs.get(id)
    if (!p) return
    const clean = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    p.log = (p.log + clean).slice(-MAX_LOG)
    this.onLog(id, clean)
  }

  async runAll(steps: LaunchStep[]) {
    const run = ++this.runId
    const todo = steps.filter((s) => s.enabled && this.procs.get(s.id)?.info.status !== 'running')
    todo.forEach((s) => this.update(s.id, s.name, { status: 'waiting' }))
    for (const s of todo) {
      if (s.delay > 0) await new Promise((r) => setTimeout(r, s.delay * 1000))
      if (run !== this.runId) return
      await this.run(s)
    }
  }

  cancelWaiting() {
    this.runId++
    for (const p of this.list()) if (p.status === 'waiting') this.update(p.id, p.name, { status: 'stopped' })
  }

  async run(s: LaunchStep) {
    if (this.procs.get(s.id)?.info.status === 'running') return
    try {
      if (s.kind === 'url') {
        if (!['http:', 'https:'].includes(new URL(s.target).protocol)) throw new Error('Only http and https links can be opened.')
        await shell.openExternal(s.target)
      } else if (!existsSync(s.target)) throw new Error(`Not found: ${s.target}`)
      else if (s.kind === 'app') {
        const err = await shell.openPath(s.target)
        if (err) throw new Error(err)
      } else if (s.kind === 'vscode') {
        const exe = await vscode()
        await new Promise<void>((ok, no) => {
          const c = spawn(exe, [s.target], { detached: true, stdio: 'ignore', env: cleanEnv() })
          c.on('error', no)
          c.on('spawn', () => { c.unref(); ok() })
        })
      } else return this.command(s)
      this.update(s.id, s.name, { status: 'opened', startedAt: Date.now() })
    } catch (e) {
      this.update(s.id, s.name, { status: 'failed' })
      this.write(s.id, `${(e as Error).message}\n`)
    }
  }

  private command(s: LaunchStep) {
    if (!s.command?.trim()) throw new Error('This step has no command.')
    const entry = this.update(s.id, s.name, { status: 'running', startedAt: Date.now(), code: undefined })
    entry.log = ''
    this.write(s.id, `${s.target}> ${s.command}\n`)
    const c = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${s.command}"`],
      { cwd: s.target, env: cleanEnv(), windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
    entry.child = c
    c.stdout!.setEncoding('utf8').on('data', (d) => this.write(s.id, d))
    c.stderr!.setEncoding('utf8').on('data', (d) => this.write(s.id, d))
    c.on('error', (e) => { this.write(s.id, `${e.message}\n`); this.update(s.id, s.name, { status: 'failed' }) })
    c.on('close', (code) => {
      if (entry.child !== c) return
      entry.child = undefined
      if (entry.info.status !== 'running') return
      this.write(s.id, `\nFinished with code ${code}\n`)
      this.update(s.id, s.name, { status: code === 0 ? 'exited' : 'failed', code })
    })
  }

  /** Ends the whole process tree: ng serve and dotnet run both start children. */
  stop(id: string) {
    const p = this.procs.get(id)
    if (!p?.child?.pid) return
    this.update(id, p.info.name, { status: 'stopped' })
    this.write(id, '\nStopped\n')
    execFile('taskkill.exe', ['/PID', String(p.child.pid), '/T', '/F'], { windowsHide: true }, () => {})
  }

  stopAllSync() {
    this.runId++
    for (const p of this.procs.values()) {
      if (p.child?.pid) try { execFileSync('taskkill.exe', ['/PID', String(p.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }) } catch { /* already gone */ }
    }
  }
}
