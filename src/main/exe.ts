import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const kind = (p: string) => { try { const s = statSync(p); return s.isFile() ? 'file' : s.isDirectory() ? 'dir' : null } catch { return null } }
const isExe = (p: string) => /\.exe$/i.test(p) && kind(p) === 'file'

/**
 * The claude.exe a path leads to: the file itself, or one in the folder. People paste folders, quotes and the
 * claude.cmd of an npm install; Windows can start none of those directly.
 */
export function claudeAt(path: string): string | null {
  const p = path.trim().replace(/^"(.*)"$/, '$1').trim()
  if (!p) return null
  if (isExe(p)) return p
  const dir = kind(p) === 'dir' ? p : kind(p) === 'file' ? dirname(p) : null
  if (!dir) return null
  return ['claude.exe', join('bin', 'claude.exe'), join('.local', 'bin', 'claude.exe'), join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')]
    .map((x) => join(dir, x)).find(isExe) ?? null
}
