import { app, Notification, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { dayKey } from '../shared/schedule'
import type { LaunchStep, Note, Settings, Todo } from '../shared/types'

/** Test runs stay silent: a notification would also add a shortcut to the real Start menu. */
export const canNotify = () => !process.env.ZEN_STRIKE_DATA && Notification.isSupported()

export const CLAUDE_HOME = process.env.ZEN_CLAUDE_HOME || join(homedir(), '.claude')
const dir = () => { const d = app.getPath('userData'); mkdirSync(d, { recursive: true }); return d }
export const dataPath = (name: string) => join(dir(), name)

/** Write to a temp file first, so a crash can never leave half a file. */
export function writeAtomic(path: string, data: string | Buffer) {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}

export function load<T>(name: string, fallback: T): T {
  const p = dataPath(name)
  if (!existsSync(p)) return fallback
  try { return JSON.parse(readFileSync(p, 'utf8')) as T } catch {
    copyFileSync(p, `${p}.damaged-${Date.now()}`) // keep it, so nothing is lost silently
    return fallback
  }
}
export const save = (name: string, value: unknown) => writeAtomic(dataPath(name), JSON.stringify(value, null, 2))

const defaults = (): Settings => ({
  theme: 'dark',
  look: 'glass',
  opening: true,
  openAtLogin: false,
  runLaunchAtLogin: true,
  claudePath: '',
  model: 'sonnet',
  shortcuts: { open: 'Ctrl+Alt+Z', format: 'Ctrl+Alt+J', unescape: 'Ctrl+Alt+U', todo: 'Ctrl+Alt+T', note: 'Ctrl+Alt+P' },
  daily: { enabled: false, time: '17:50', windowMinutes: 20, days: [1, 2, 3, 4, 5], dayHours: 7.5, startTime: '09:00', url: '', project: '', workspace: '', shareMeetings: false, useMeetings: true },
  radar: { enabled: true, notify: true, minutes: 10 },
  updateFolder: ''
})

let settings: Settings | undefined
export function getSettings(): Settings {
  if (!settings) {
    const d = defaults(), s = load<Partial<Settings>>('settings.json', {})
    settings = { ...d, ...s, shortcuts: { ...d.shortcuts, ...s.shortcuts }, daily: { ...d.daily, ...s.daily }, radar: { ...d.radar, ...s.radar } }
  }
  return settings
}
export function setSettings(next: Settings) { settings = next; save('settings.json', next) }

export const getTodos = () => load<Todo[]>('todos.json', [])
export const setTodos = (t: Todo[]) => save('todos.json', t)
/** Quick notes about the day. Kept for a month, then dropped. */
export const getNotes = (day?: string) => load<Note[]>('notes.json', []).filter((n) => !day || dayKey(new Date(n.at)) === day)
export const setNotes = (n: Note[]) => save('notes.json', n.filter((x) => Date.now() - Date.parse(x.at) < 31 * 864e5))
export const getSteps = () => load<LaunchStep[]>('launch.json', [])
export const setSteps = (s: LaunchStep[]) => save('launch.json', s)

/** A value that is encrypted for this Windows account. */
function secret(file: string, name: string) {
  const has = () => existsSync(dataPath(file))
  return {
    has,
    set(value: string) {
      if (!value) return rmSync(dataPath(file), { force: true })
      if (!safeStorage.isEncryptionAvailable()) throw new Error(`Windows encryption is not available, so the ${name} was not saved.`)
      writeAtomic(dataPath(file), safeStorage.encryptString(value))
    },
    read(): string {
      if (!has()) throw new Error(`Add your ${name} in Settings first.`)
      try { return safeStorage.decryptString(readFileSync(dataPath(file))) } catch {
        throw new Error(`The saved ${name} cannot be read on this Windows account. Enter it again in Settings.`)
      }
    }
  }
}
export const { has: hasPat, set: setPat, read: readPat } = secret('devops-token.bin', 'DevOps token')
export const { has: hasCalendar, set: setCalendar, read: readCalendar } = secret('calendar-link.bin', 'calendar link')
