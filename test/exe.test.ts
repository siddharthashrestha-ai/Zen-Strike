import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { claudeAt } from '../src/main/exe'

const dir = mkdtempSync(join(tmpdir(), 'zen-exe-'))
const put = (...p: string[]) => { const f = join(dir, ...p); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, ''); return f }
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('claudeAt', () => {
  it('takes the program, also in quotes or with spaces', () => { const f = put('direct', 'claude.exe'); expect([claudeAt(f), claudeAt(` "${f}" `), claudeAt(join(dir, 'direct'))]).toEqual([f, f, f]) })
  it('refuses a folder without Claude, a missing file and nothing', () => { mkdirSync(join(dir, 'Downloads')); expect([claudeAt(join(dir, 'Downloads')), claudeAt(join(dir, 'gone.exe')), claudeAt('')]).toEqual([null, null, null]) })
  it('refuses a folder that is named like a program', () => { mkdirSync(join(dir, 'odd', 'claude.exe'), { recursive: true }); expect(claudeAt(join(dir, 'odd'))).toBeNull() })
  it('finds the program behind an npm install', () => { const cmd = put('npm', 'claude.cmd'), f = put('npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'); expect(claudeAt(cmd)).toBe(f) })
})
