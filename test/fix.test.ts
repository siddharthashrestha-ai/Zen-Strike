import { describe, expect, it } from 'vitest'
import { aiFindings, applyEdits, diffLines, isRemote, locate } from '../src/shared/fix'

const e = (search: string, replace: string) => ({ file: 'a.ts', search, replace })
describe('edits', () => {
  it('keeps Windows line endings, BOM and everything else byte for byte', () => {
    expect(applyEdits('\uFEFFa\r\nb\r\nc\r\n', [e('a\nb', 'a\nx\nb')])).toBe('\uFEFFa\r\nx\r\nb\r\nc\r\n')
    expect(applyEdits('a\nb\r\nc\n', [e('b', 'B')])).toBe('a\nB\r\nc\n')
  })
  it('treats code as plain text, never as a pattern', () => {
    expect(applyEdits('f(a.b)$1 [x]*', [e('f(a.b)$1 [x]*', "$& $' $1")])).toBe("$& $' $1")
    expect(locate('fXaXb)', e('f(a.b)', 'z'))).toContain('not found')
  })
  it('refuses missing, repeated, empty and pointless edits', () => {
    expect(locate('x\nx', e('x', 'y'))).toContain('2 times')
    for (const [s, r] of [['', 'y'], ['  ', 'y'], ['q', 'y'], ['x', 'x']]) expect(typeof locate('x', e(s, r))).toBe('string')
    expect(() => applyEdits('a b', [e('a', 'c'), e('a', 'd')])).toThrow()
    expect(locate('1\n2\n3', e('3', '4'))).toMatchObject({ line: 3 })
  })
  it('shows only what changes', () => {
    expect(diffLines(e('a\nb\nc', 'a\nX\nY\nc')).map((l) => l.kind + l.text)).toEqual([' a', '-b', '+X', '+Y', ' c'])
    expect(diffLines(e('a\nb', '')).map((l) => l.kind + l.text)).toEqual(['-a', '-b'])
    expect(diffLines(e('a', 'a\na')).map((l) => l.kind + l.text)).toEqual([' a', '+a'])
  })
})
describe('reviewer', () => {
  const t = (id: number, content: string, o = {}) => ({ id, status: 'active', comments: [{ content, author: { id: 'bot' } }], ...o })
  it('finds open problems from the AI reviewer only', () => {
    const warn = '## Zen-AI-PR-Reviewer — WARN\n- **[Major]** [PR] Missing work-item context'
    expect(aiFindings([t(1, warn), t(2, 'Null check missing', { threadContext: { filePath: '/a.ts', rightFileStart: { line: 4 } } }), t(3, 'human note', { comments: [{ content: 'hi', author: { id: 'asha' } }] }), t(4, warn, { status: 'fixed' })]).map((x) => [x.id, x.where])).toEqual([[1, 'whole pull request'], [2, '/a.ts line 4']])
    expect(aiFindings([t(1, 'Zen-AI-PR-Reviewer — PASS')])).toEqual([])
  })
  it('matches the right repository', () => {
    const s = 'https://d.example/Coll/Zen'
    expect(isRemote('https://me@d.example/Coll/Zen/_git/My%20UI', s, 'My UI')).toBe(true)
    expect(isRemote('https://evil.example/Coll/Zen/_git/UI', s, 'UI')).toBe(false)
    expect(isRemote('https://d.example/Coll/Zen/_git/UI2', s, 'UI')).toBe(false)
  })
})
