import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CLAUDE_HOME, getSettings, setPat, setSettings } from './store'

const TASK = 'Claude Daily DevOps Tasks'
const dir = () => join(CLAUDE_HOME, 'skills', 'daily-devops-tasks')
const ps = (cmd: string) => new Promise<string>((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: 30_000 },
  (e, out, err) => (e ? no(new Error(String(err || e.message).trim().slice(0, 300))) : ok(String(out).trim()))))

export async function legacyStatus() {
  const state = await ps(`(Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue).State`).catch(() => '')
  return { canImport: existsSync(join(dir(), 'devops.env')) && existsSync(join(dir(), 'config.json')), scheduled: !!state && state !== 'Disabled' }
}
export const disableLegacy = () => ps(`Disable-ScheduledTask -TaskName '${TASK}' -ErrorAction Stop | Out-Null`)

/** Brings over the settings and the token. The token goes straight into encrypted storage and is never shown. */
export function importLegacy() {
  const strip = (s: string) => s.replace(/^\uFEFF/, '')
  const cfg = JSON.parse(strip(readFileSync(join(dir(), 'config.json'), 'utf8')))
  const env: Record<string, string> = {}
  for (const line of strip(readFileSync(join(dir(), 'devops.env'), 'utf8')).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_]\w*)\s*[=:]\s*(.*)$/.exec(line)
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
  if (!env.DEVOPS_URL || !env.DEVOPS_PAT) throw new Error('The existing setup has no DevOps address or token.')
  const s = getSettings()
  setPat(env.DEVOPS_PAT)
  setSettings({ ...s, daily: { ...s.daily, url: env.DEVOPS_URL, project: cfg.project || s.daily.project, workspace: cfg.workspace || s.daily.workspace, time: cfg.scheduleTime || s.daily.time, windowMinutes: Number(cfg.windowMinutes) || 20, dayHours: Number(cfg.dayHours) || 7.5 } })
}
