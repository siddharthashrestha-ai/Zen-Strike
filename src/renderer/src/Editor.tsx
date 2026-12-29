import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { basicSetup } from 'codemirror'
import { isolateHistory, undo } from '@codemirror/commands'
import { json } from '@codemirror/lang-json'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

const colours = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--key)' }, { tag: t.string, color: 'var(--str)' }, { tag: t.number, color: 'var(--num)' }, { tag: [t.bool, t.null], color: 'var(--lit)' }])
const look = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--bg)', color: 'var(--text)', fontSize: '12.5px' }, '&.cm-focused': { outline: 'none', boxShadow: 'inset 2px 0 var(--accent)' },
  '.cm-scroller': { fontFamily: "'Cascadia Code','Cascadia Mono',Consolas,monospace", lineHeight: '19px' }, '.cm-content': { caretColor: 'var(--accent)', padding: '12px 0' }, '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--muted)', border: '0' }, '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--raised) 45%, transparent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent) !important' },
  '.cm-placeholder': { color: 'var(--muted)' }, '.cm-foldPlaceholder': { backgroundColor: 'var(--raised)', border: '0', color: 'var(--muted)' },
  '.cm-panels': { backgroundColor: 'var(--solid)', color: 'var(--text)', borderColor: 'var(--line)' }, '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--raised)', borderColor: 'var(--line)' }, '.cm-matchingBracket': { backgroundColor: 'var(--raised) !important', outline: '1px solid var(--muted)' }
})

export interface EditorHandle { set(text: string): void; undo(): void; goTo(pos: number): void }

/** Draws only the visible lines, so files with 100,000 lines stay quick. */
export function Editor({ onChange, ref }: { onChange: (text: string, typed: boolean) => void; ref: Ref<EditorHandle> }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(undefined), cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    const v = view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [basicSetup, json(), syntaxHighlighting(colours), look, placeholder('Paste JSON or escaped text here'), EditorView.contentAttributes.of({ 'aria-label': 'JSON text' }),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current(u.state.doc.toString(), u.transactions.some((x) => x.isUserEvent('input') || x.isUserEvent('delete'))) })]
      })
    })
    Object.assign(host.current!, { editorView: v }) // lets the end-to-end tests read the whole document
    return () => v.destroy()
  }, [])
  useImperativeHandle(ref, () => ({
    set: (text) => view.current!.dispatch({ changes: { from: 0, to: view.current!.state.doc.length, insert: text }, selection: { anchor: 0 }, scrollIntoView: true, annotations: isolateHistory.of('full') }),
    undo: () => { undo(view.current!); view.current!.focus() },
    goTo: (pos) => { const v = view.current!, at = Math.min(pos, v.state.doc.length); v.dispatch({ selection: { anchor: at, head: Math.min(at + 1, v.state.doc.length) }, effects: EditorView.scrollIntoView(at, { y: 'center' }) }); v.focus() }
  }), [])
  return <div ref={host} className="cm" />
}
