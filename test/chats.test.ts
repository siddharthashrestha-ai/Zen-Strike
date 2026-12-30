import { describe, expect, it } from 'vitest'
import { typed } from '../src/shared/chats'
import { noteIds, storyIds } from '../src/shared/tasks'

const cmd = (name: string, args = '') => `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`

describe('typed', () => {
  it('keeps a slash command and what was given to it', () => expect(typed(cmd('team', 'resume 41001 also\nverify this'))).toEqual({ text: '/team resume 41001 also verify this', command: true }))
  it('keeps text next to a command and drops what the editor adds', () => expect(typed(`${cmd('fix')}\n<ide_opened_file>secret.ts</ide_opened_file> the export`)?.text).toBe('/fix the export'))
  it('leaves out commands that only steer Claude Code', () => expect([typed(cmd('clear')), typed(cmd('model', 'opus')), typed('<local-command-stdout>ok</local-command-stdout>')]).toEqual([null, null, null]))
  it('reads ordinary messages as before', () => {
    expect(typed('<ide_selection>x</ide_selection> fix  the\nrounding')).toEqual({ text: 'fix the rounding', command: false })
    expect([typed(''), typed('[Request interrupted by user]'), typed('<task-notification>done</task-notification>')]).toEqual([null, null, null])
  })
})

describe('work items in commands and links', () => {
  it('finds a loose number in a command', () => expect(noteIds('16:58  /team resume 41001')).toEqual([41001]))
  it('finds the number in a DevOps link, and not in a query', () => {
    expect(storyIds('see https://h.example/Coll/Zen/_workitems/edit/41002/ and https://h.example/Coll/Zen/_queries/edit/64638/?triage=true')).toEqual([41002])
  })
})
