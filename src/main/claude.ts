import { spawn, execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { getSettings } from './store'

const where = (name: string) => new Promise<string[]>((ok) =>
  execFile('where.exe', [name], { windowsHide: true }, (_e, out) => ok(String(out ?? '').split(/\r?\n/).filter(Boolean))))

export async function findClaude(): Promise<string> {
  const chosen = getSettings().claudePath
  if (chosen) {
    if (!existsSync(chosen)) throw new Error(`Claude was not found at ${chosen}. Fix the path in Settings.`)
    return chosen
  }
  const native = join(homedir(), '.local', 'bin', 'claude.exe')
  if (existsSync(native)) return native
  const exe = (await where('claude')).find((p) => p.toLowerCase().endsWith('.exe'))
  if (exe) return exe
  throw new Error('Claude Code was not found. Install it, or set the path to claude.exe in Settings.')
}

/**
 * One structured answer from the developer's own Claude Code login. Every tool, hook, plugin and MCP server is
 * off: work logs are untrusted text, and this call can only return words.
 */
export async function askClaude<T>(system: string, prompt: string, schema: object, limit = 180_000): Promise<T> {
  const exe = await findClaude()
  const args = ['-p', '--output-format', 'json', '--model', getSettings().model, '--tools', '', '--safe-mode', '--strict-mcp-config',
    '--no-session-persistence', '--system-prompt', system, '--json-schema', JSON.stringify(schema)]
  const env = { ...process.env }
  delete env.CLAUDECODE
  return new Promise<T>((resolve, reject) => {
    const p = spawn(exe, args, { cwd: app.getPath('userData'), env, windowsHide: true })
    const out: Buffer[] = [], err: Buffer[] = []
    const timer = setTimeout(() => { p.kill(); reject(new Error(`Claude took longer than ${limit / 60_000} minutes. Try again.`)) }, limit)
    p.stdout.on('data', (d) => out.push(d))
    p.stderr.on('data', (d) => err.push(d))
    p.stdin.on('error', () => { /* reported by close */ })
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`Claude could not start: ${e.message}`)) })
    p.on('close', () => {
      clearTimeout(timer)
      try {
        const r = JSON.parse(Buffer.concat(out).toString('utf8'))
        if (r.is_error || !r.structured_output) reject(new Error(`Claude could not answer: ${String(r.result || r.subtype).slice(0, 300)}`))
        else resolve(r.structured_output as T)
      } catch {
        reject(new Error(`Claude could not answer: ${(Buffer.concat(err).toString('utf8') || Buffer.concat(out).toString('utf8')).slice(0, 300) || 'no output'}`))
      }
    })
    p.stdin.end(prompt)
  })
}
