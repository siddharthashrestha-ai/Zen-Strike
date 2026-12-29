import { globalShortcut } from 'electron'
import type { HotkeyStatus, Shortcuts } from '../shared/types'

/**
 * "Ctrl+Alt+J" is a normal shortcut. "Ctrl+J, U" is a two-step chord: after the first keys, the second is
 * listened for during a few seconds, shown on screen, with or without the first step's modifiers still held.
 */
const steps = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const RISKY = new Set(['A', 'C', 'V', 'X', 'Z', 'S', 'Y', 'F', 'W', 'T', 'N', 'P'].map((k) => `Ctrl+${k}`))

export function checkShortcut(s: string): string | undefined {
  const parts = steps(s)
  if (!parts.length) return undefined
  if (parts.length > 2) return 'Use one or two steps.'
  if (!/^(Ctrl|Alt|Shift|Super)\+/.test(parts[0])) return 'Start with Ctrl, Alt, Shift or Win.'
  if (/^Shift\+[A-Z0-9]$/.test(parts[0])) return 'That would block a normal typing key.'
  if (RISKY.has(parts[0])) return `${parts[0]} is used by nearly every app, so it would stop working there.`
  return undefined
}

const LABELS: Record<keyof Shortcuts, string> = { open: 'show Zen Strike', format: 'format the selected JSON', unescape: 'unescape the selected text', todo: 'add a to-do', note: 'write a note' }
const WAIT = 4000
let endChord: (() => void) | undefined

export function registerHotkeys(map: Shortcuts, fire: (a: keyof Shortcuts) => void, hint: (text: string | null) => void = () => {}): HotkeyStatus[] {
  endChord?.()
  globalShortcut.unregisterAll()
  const out: HotkeyStatus[] = []
  const chords = new Map<string, { action: keyof Shortcuts; key: string }[]>()
  const singles = new Set<string>()
  const reg = (acc: string, fn: () => void) => { try { return globalShortcut.register(acc, fn) } catch { return false } }

  for (const action of Object.keys(map) as (keyof Shortcuts)[]) {
    const accelerator = map[action].trim()
    if (!accelerator) continue
    const bad = checkShortcut(accelerator)
    if (bad) { out.push({ action, accelerator, ok: false, reason: bad }); continue }
    const [first, second] = steps(accelerator)
    if (second) { chords.set(first, [...(chords.get(first) ?? []), { action, key: second }]); continue }
    if (singles.has(first)) { out.push({ action, accelerator, ok: false, reason: 'Another Zen Strike shortcut uses this.' }); continue }
    const ok = reg(first, () => fire(action))
    if (ok) singles.add(first)
    out.push({ action, accelerator, ok, reason: ok ? undefined : 'Another app already uses this shortcut.' })
  }

  for (const [first, targets] of chords) {
    // "Ctrl+L, L" pressed with Ctrl still down sends the first step twice, so the second one counts as the answer.
    const same = targets.find((t) => t.key.split('+').pop() === first.split('+').pop())
    let last = 0, pending: (() => void) | undefined = () => {}
    const ok = !singles.has(first) && reg(first, () => {
      const now = Date.now(), held = now - last < 60
      last = now
      if (held) return // Windows repeats a key that is held down
      const again = same && endChord === pending
      endChord?.()
      if (again) return fire(same.action)
      const keys: string[] = []
      const timer = setTimeout(() => endChord?.(), WAIT)
      pending = endChord = () => { clearTimeout(timer); keys.forEach((k) => globalShortcut.unregister(k)); endChord = undefined; hint(null) }
      hint(targets.map((t) => `${t.key.split('+').pop()}|${LABELS[t.action]}`).join('\n'))
      const mods = first.split('+').slice(0, -1).join('+')
      for (const t of targets) {
        const bare = t.key.split('+').pop()!
        for (const k of [bare, `${mods}+${bare}`]) {
          if (k !== first && !keys.includes(k) && !singles.has(k) && reg(k, () => { endChord?.(); fire(t.action) })) keys.push(k)
        }
      }
    })
    for (const t of targets) out.push({ action: t.action, accelerator: `${first}, ${t.key}`, ok, reason: ok ? undefined : `${first} is already in use.` })
  }
  return out
}
