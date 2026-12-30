import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { basicSetup } from 'codemirror'
import { isolateHistory, undo } from '@codemirror/commands'
import { json } from '@codemirror/lang-json'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, SearchQuery, searchPanelOpen, setSearchQuery } from '@codemirror/search'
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
  // The search bar above the editor replaces the built-in panel, which only has to be open for the marks.
  '.cm-panels': { display: 'none' }, '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--warn) 30%, transparent)', borderRadius: '3px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--accent)' }, '.cm-searchMatch-selected, .cm-searchMatch-selected *': { color: 'var(--on-accent) !important' }, '.cm-matchingBracket': { backgroundColor: 'var(--raised) !important', outline: '1px solid var(--muted)' }
})

export interface Found { count: number; at: number }
export interface EditorHandle {
  set(text: string): void; undo(): void; goTo(pos: number): void; focus(): void
  /** Marks every match and moves to the first one from the cursor. */
  find(text: string, matchCase: boolean, by: string): void
  step(back: boolean): void
  replace(all: boolean): void
  /** The selected text, when it is short enough to search for. */
  selected(): string
}

/** Where every match starts. Plain string search, because the library's own takes seconds on a large file. */
function matches(doc: string, find: string, matchCase: boolean): number[] {
  if (!find) return []
  let text = doc, needle = find
  if (!matchCase) {
    // A few letters change length in lower case, which would move every position after them.
    const low = (t: string) => { const l = t.toLowerCase(); return l.length === t.length ? l : t.replace(/[\s\S]/g, (c) => { const x = c.toLowerCase(); return x.length === 1 ? x : c }) }
    text = low(doc); needle = low(find)
  }
  const out: number[] = []
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) out.push(i)
  return out
}

/** Draws only the visible lines, so files with 100,000 lines stay quick. */
export function Editor({ onChange, onFound, ref }: { onChange: (text: string, typed: boolean) => void; onFound: (f: Found) => void; ref: Ref<EditorHandle> }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(undefined), starts = useRef<number[]>([]), cb = useRef(onChange), tell = useRef(onFound)
  cb.current = onChange
  tell.current = onFound
  useEffect(() => {
    const v = view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [search({ createPanel: () => ({ dom: document.createElement('div') }) }), basicSetup, json(), syntaxHighlighting(colours), look, placeholder('Paste JSON or escaped text here'), EditorView.contentAttributes.of({ 'aria-label': 'JSON text' }),
          EditorView.updateListener.of((u) => {
            const asked = u.transactions.some((x) => x.effects.some((e) => e.is(setSearchQuery)))
            if (asked || u.docChanged) { const q = getSearchQuery(u.state); starts.current = q.search ? matches(u.state.doc.toString(), q.search, q.caseSensitive) : [] }
            if (asked || u.docChanged || u.selectionSet) {
              const { from, to } = u.state.selection.main
              const i = from === to ? -1 : starts.current.indexOf(from)
              tell.current({ count: starts.current.length, at: i >= 0 && to - from === getSearchQuery(u.state).search.length ? i + 1 : 0 })
            }
          }),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current(u.state.doc.toString(), u.transactions.some((x) => x.isUserEvent('input') || x.isUserEvent('delete'))) })]
      })
    })
    Object.assign(host.current!, { editorView: v }) // lets the end-to-end tests read the whole document
    return () => v.destroy()
  }, [])
  const select = (at: number | undefined) => {
    const v = view.current!
    if (at !== undefined) v.dispatch({ selection: { anchor: at, head: at + getSearchQuery(v.state).search.length }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
  }
  useImperativeHandle(ref, () => ({
    set: (text) => view.current!.dispatch({ changes: { from: 0, to: view.current!.state.doc.length, insert: text }, selection: { anchor: 0 }, scrollIntoView: true, annotations: isolateHistory.of('full') }),
    undo: () => { undo(view.current!); view.current!.focus() },
    goTo: (pos) => { const v = view.current!, at = Math.min(pos, v.state.doc.length); v.dispatch({ selection: { anchor: at, head: Math.min(at + 1, v.state.doc.length) }, effects: EditorView.scrollIntoView(at, { y: 'center' }) }); v.focus() },
    focus: () => view.current!.focus(),
    find: (text, matchCase, by) => {
      const v = view.current!, q = new SearchQuery({ search: text, caseSensitive: matchCase, literal: true, replace: by }), old = getSearchQuery(v.state)
      if (!searchPanelOpen(v.state)) openSearchPanel(v)
      const { from } = v.state.selection.main, same = old.search === text && old.caseSensitive === matchCase
      v.dispatch({ effects: setSearchQuery.of(q), ...(!same && { selection: { anchor: from } }) })
      if (!same) select(starts.current.find((x) => x >= from) ?? starts.current[0])
    },
    step: (back) => {
      const { from, to } = view.current!.state.selection.main, s = starts.current
      select(back ? s.findLast((x) => x < from) ?? s.at(-1) : s.find((x) => x >= to) ?? s[0])
    },
    replace: (all) => { (all ? replaceAll : replaceNext)(view.current!) },
    selected: () => { const s = view.current!.state, { from, to } = s.selection.main, t = to - from > 200 ? '' : s.sliceDoc(from, to); return t.includes('\n') ? '' : t }
  }), [])
  return <div ref={host} className="cm" />
}
