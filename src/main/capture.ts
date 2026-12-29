import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { clipboard, ClipboardItem } from 'electron'
import type { JsonHandoff } from '../shared/types'

let helper: ChildProcessWithoutNullStreams | undefined
let ready: Promise<void> = Promise.resolve()
let started = false
let waiting: ((r: string) => void) | undefined

export function startCapture(script: string) {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true })
  helper = p
  started = false
  ready = new Promise((ok) => {
    createInterface({ input: p.stdout }).on('line', (l) => { if (l === 'ready') { started = true; ok() } else { waiting?.(l); waiting = undefined } })
    const end = () => { if (helper === p) helper = undefined; ok(); waiting?.('none'); waiting = undefined }
    p.on('error', end)
    p.on('exit', end)
  })
  p.stdin.on('error', () => {})
  p.stderr.resume()
}
export const stopCapture = () => { helper?.kill(); helper = undefined }

const KEEP = ['text/plain', 'text/html', 'text/rtf', 'image/png']
/** Copies the clipboard into memory, so it can be put back after the selection has been read. */
async function snapshot(): Promise<Record<string, Blob>> {
  const out: Record<string, Blob> = {}
  try {
    for (const item of await clipboard.read()) {
      for (const t of item.types) if (KEEP.includes(t) && !out[t]) out[t] = (await item.getType(t)) as Blob
    }
  } catch { /* unreadable content is left alone */ }
  return out
}

let active = false
/** The selected text in whatever app is in front, leaving the clipboard as it was. */
export async function captureSelection(mode: JsonHandoff['mode'], script: string): Promise<JsonHandoff | null> {
  if (active) return null
  active = true
  try {
    if (!helper) startCapture(script)
    await Promise.race([ready, new Promise((r) => setTimeout(r, 6000))])
    const before = await snapshot()
    const beforeText = await clipboard.readText().catch(() => '')
    const got = await new Promise<string>((ok) => {
      if (!helper) return ok('none')
      const t = setTimeout(() => { waiting = undefined; ok('none') }, 4000)
      waiting = (r) => { clearTimeout(t); ok(r) }
      helper.stdin.write('copy\n')
    })
    if (got === 'ok') {
      const text = await clipboard.readText()
      // Files and other special content cannot be put back, so then the copied text stays.
      if (Object.keys(before).length) await clipboard.write([new ClipboardItem(before)]).catch(() => {})
      if (text.trim()) return { text, mode, source: 'selection' }
    }
    return { text: beforeText, mode, source: beforeText.trim() ? 'clipboard' : 'empty', blocked: !started }
  } finally { active = false }
}
