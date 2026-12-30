import { memo, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowDown, ArrowUp, CaseSensitive, ChevronDown, ChevronRight, Copy, Keyboard, Replace, Search, Undo2, X } from 'lucide-react'
import { childPath, escapeText, expandNested, JsonError, parse, print, sortKeys, stats, unescapeText, type JNode } from '../../../shared/json'
import { api, useData, useEvent } from '../api'
import { Editor, type EditorHandle, type Found } from '../Editor'
import type { Page } from '../main'
import { Empty, Keys, Toast } from '../ui'

const PAGE = 200
const preview = (n: JNode) => (n.t === 'obj' ? `{ ${n.entries.length} ${n.entries.length === 1 ? 'key' : 'keys'} }` : n.t === 'arr' ? `[ ${n.items.length} ${n.items.length === 1 ? 'item' : 'items'} ]` : n.t === 'str' ? JSON.stringify(n.v) : n.t === 'num' ? n.raw : n.v)
const copyText = (n: JNode) => (n.t === 'str' ? n.v : print(n, 2))

/** Paths to show for a search: every match and the branches that lead to it. */
function findMatches(root: JNode, q: string, matchCase: boolean) {
  const show = new Set<string>(), hits = new Set<string>()
  // Text copied from the editor can carry its quotes and colon, such as "name":
  const low = (s: string) => (matchCase ? s : s.toLowerCase()), needle = low(/^"([^"]+)"?\s*:?$/.exec(q)?.[1] ?? q)
  const walk = (n: JNode, path: string, key: string): boolean => {
    let hit = low(key).includes(needle) || (n.t !== 'obj' && n.t !== 'arr' && low(n.t === 'str' ? n.v : preview(n)).includes(needle))
    if (hit) hits.add(path)
    if (n.t === 'obj') for (const e of n.entries) hit = walk(e.value, childPath(path, e.key), e.key) || hit
    if (n.t === 'arr') n.items.forEach((c, i) => { hit = walk(c, childPath(path, i), '') || hit })
    if (hit) show.add(path)
    return hit
  }
  walk(root, '$', '')
  return { show, hits }
}

interface NodeProps { n: JNode; name?: string | number; path: string; depth: number; openTo: number; found: ReturnType<typeof findMatches> | null; onCopy: (t: string, what: string) => void }
const Node = memo(function Node({ n, name, path, depth, openTo, found, onCopy }: NodeProps) {
  const [open, setOpen] = useState(depth < openTo)
  const [limit, setLimit] = useState(PAGE)
  if (found && !found.show.has(path)) return null
  const box = n.t === 'obj' || n.t === 'arr'
  const kids = n.t === 'obj' ? n.entries.map((e) => [e.key, e.value] as const) : n.t === 'arr' ? n.items.map((v, i) => [i, v] as const) : []
  const isOpen = found ? true : open
  const list = found ? kids.filter(([k]) => found.show.has(childPath(path, k))) : kids
  const label = name === undefined ? 'root' : String(name)
  return (
    <div className="node" role="treeitem" aria-expanded={box ? isOpen : undefined}>
      <div className={`line ${found?.hits.has(path) ? 'hit' : ''}`} style={{ paddingLeft: depth * 16 }}>
        {box && kids.length ? <button className="twist" aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${label}`} onClick={() => setOpen(!open)}>{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="twist" />}
        <button className="key" title={`Copy path ${path}`} onClick={() => onCopy(path, 'Path')}>{label}</button>
        <span className={`val ${n.t}`} title={n.t === 'str' && n.v.length > 200 ? 'Long text shortened. Copy for all of it.' : undefined}>{preview(n).slice(0, 400)}</span>
        <button className="copy" aria-label={`Copy value of ${label}`} title="Copy value" onClick={() => onCopy(copyText(n), 'Value')}><Copy size={13} /></button>
      </div>
      {isOpen && box && <div role="group">
        {list.slice(0, limit).map(([k, v], i) => <Node key={i} n={v} name={k} path={childPath(path, k)} depth={depth + 1} openTo={openTo} found={found} onCopy={onCopy} />)}
        {list.length > limit && <button className="link" style={{ marginLeft: depth * 16 + 36 }} onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more of {list.length - limit}</button>}
      </div>}
    </div>
  )
})

export function Json({ hidden, go }: { hidden: boolean; go: (p: Page) => void }) {
  const toast = useContext(Toast)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [q, setQ] = useState('')
  const [matchCase, setMatchCase] = useState(false), [swap, setSwap] = useState(false), [by, setBy] = useState('')
  const [hit, setHit] = useState<Found>({ count: 0, at: 0 })
  const seek = useRef<HTMLInputElement>(null), [finding, setFinding] = useState(false)
  const openSearch = () => { flushSync(() => setFinding(true)); seek.current!.focus(); seek.current!.select() }
  const closeSearch = () => { setFinding(false); setQ(''); setSwap(false); area.current!.focus() }
  const [openTo, setOpenTo] = useState(2)
  const area = useRef<EditorHandle>(null)
  const [cfg] = useData(api.getSettings, 'settings')
  const format1 = cfg?.settings.shortcuts.format, unescape1 = cfg?.settings.shortcuts.unescape
  const badKey = cfg?.hotkeys.find((k) => !k.ok && (k.action === 'format' || k.action === 'unescape'))
  const slow = useDeferredValue(text), query = useDeferredValue(q.trim()), asking = !!q.trim()
  const doc = useMemo(() => {
    if (!slow.trim()) return null
    try { const r = parse(slow); return { ...r, info: stats(r.root) } } catch (e) { return { error: e as Error } }
  }, [slow])
  const root = doc && 'root' in doc ? doc.root : null
  const found = useMemo(() => (root && asking && query ? findMatches(root, query, matchCase) : null), [root, asking, query, matchCase])

  useEffect(() => area.current!.find(q, matchCase, swap ? by : ''), [q, matchCase, swap, by])
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey && !e.altKey, inText = !!(e.target as Element).closest?.('.cm')
    if (ctrl && !e.shiftKey && (k === 'f' || k === 'h')) {
      const s = inText && !hit.at ? area.current!.selected() : ''
      if (s) setQ(s)
      if (k === 'h') setSwap(true)
      openSearch()
    } else if (e.key === 'F3' || (ctrl && k === 'g')) { if (q) area.current!.step(e.shiftKey); else openSearch() }
    else if (e.key === 'Escape' && inText && finding) closeSearch()
    else return
    e.preventDefault(); e.stopPropagation()
  }
  // Caught before the editor sees them, so they work the same everywhere on this page.
  useEffect(() => {
    if (hidden) return
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [hidden])

  const replace = (next: string, message: string) => {
    if (next !== text) area.current!.set(next)
    setNote(message)
  }
  const fail = (e: unknown) => toast(e instanceof JsonError ? `Line ${e.line}, column ${e.col}: ${e.message}` : (e as Error).message, true)
  const repaired = (r: string[]) => (r.length ? `${r.join('. ')}.` : '')
  const format = (indent: number) => { try { const r = parse(text); replace(print(r.root, indent), repaired(r.repairs) || (indent ? 'Formatted.' : 'Minified.')) } catch (e) { fail(e) } }
  const unescape = (src = text) => {
    const u = unescapeText(src)
    try {
      const r = parse(u.text), x = expandNested(r.root)
      const what = [u.layers && `Removed ${u.layers} ${u.layers === 1 ? 'layer' : 'layers'} of escaping`, x.expanded && `opened ${x.expanded} nested JSON ${x.expanded === 1 ? 'value' : 'values'}`].filter(Boolean).join(', ')
      replace(print(x.root, 2), what ? `${what[0].toUpperCase()}${what.slice(1)}.` : 'Nothing was escaped. Formatted instead.')
    } catch { replace(u.text, u.layers ? 'Unescaped. The result is plain text, not JSON.' : 'Nothing to unescape.') }
  }
  const act = useRef({ unescape, replace })
  act.current = { unescape, replace }
  const take = () => void api.takeHandoff().then((h) => {
    if (!h) return
    if (h.blocked) toast('Zen Strike could not read your selection, because its helper was stopped, usually by security software. Copy the text first, then press the shortcut.', true)
    if (h.blocked && h.source === 'empty') return
    if (h.source === 'empty') return toast('Select some text first, then press the shortcut.', true)
    const from = h.source === 'clipboard' ? 'Nothing was selected, so this came from your clipboard. ' : ''
    if (h.mode === 'unescape') { act.current.unescape(h.text); if (from) setNote(from) }
    else {
      try { const r = parse(h.text); act.current.replace(print(r.root, 2), from + (repaired(r.repairs) || (from ? 'Formatted.' : 'Formatted from your selection.'))) } catch { act.current.replace(h.text, `${from}This is not valid JSON yet.`) }
    }
  })
  useEvent('handoff', take)
  useEffect(take, [])

  const onCopy = useMemo(() => (t: string, what: string) => void api.copy(t).then(() => toast(`${what} copied.`)), [toast])
  const err = doc && 'error' in doc ? doc.error : null
  return (
    <div className="json" hidden={hidden}>
      <div className="anywhere"><Keyboard size={17} />{format1 || unescape1 ? <p><b>Works in every app.</b> Select text anywhere, then press {format1 && <><Keys value={format1} /> to format it here</>}{format1 && unescape1 && ', or '}{unescape1 && <><Keys value={unescape1} /> to unescape it</>}.</p> : <p><b>Format JSON from any app</b> with one shortcut. None is set yet.</p>}
        {badKey && <small className="bad" role="alert">{badKey.accelerator}: {badKey.reason}</small>}<button className="link" onClick={() => go('settings')}>{badKey ? 'Choose another' : format1 || unescape1 ? 'Change' : 'Set one'}</button></div>
      <div className="tools" role="toolbar" aria-label="JSON tools">
        <button className="btn primary" disabled={!text.trim()} onClick={() => format(2)}>Format</button>
        <button className="btn" disabled={!text.trim()} onClick={() => unescape()}>Unescape</button>
        <button className="btn" disabled={!text} onClick={() => replace(escapeText(text), 'Escaped, ready to paste inside quotes.')}>Escape</button>
        <button className="btn" disabled={!text.trim()} onClick={() => format(0)}>Minify</button>
        <button className="btn" disabled={!root} onClick={() => root && replace(print(sortKeys(root), 2), 'Keys sorted A to Z.')}>Sort keys</button>
        <span className="grow" />
        <button className={`btn quiet ${finding ? 'on' : ''}`} title="Search (Ctrl+F)" aria-expanded={finding} onClick={() => (finding ? closeSearch() : openSearch())}><Search size={15} />Search</button>
        <button className="btn quiet" onClick={() => { area.current!.undo(); setNote('') }}><Undo2 size={15} />Undo</button>
        <button className="btn quiet" disabled={!text} onClick={() => onCopy(text, 'Text')}><Copy size={15} />Copy</button>
        <button className="btn quiet" onClick={() => void api.paste().then((t) => replace(t, 'Pasted.'))}>Paste</button>
        <button className="btn quiet" disabled={!text} onClick={() => replace('', 'Cleared.')}>Clear</button>
      </div>
      {finding && <div className="seek" role="search" onKeyDown={(e) => { if (e.key === 'Escape') closeSearch() }}>
        <div className={`field ${q && !hit.count ? 'none' : ''}`}>
          <Search size={16} />
          <input ref={seek} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search keys and values" aria-label="Search JSON" spellCheck={false}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); area.current!.step(e.shiftKey) } }} />
          {q && <span className="hits" role="status">{!hit.count ? 'No matches' : hit.at ? `${hit.at.toLocaleString()} of ${hit.count.toLocaleString()}` : `${hit.count.toLocaleString()} found`}</span>}
        </div>
        <button className="icon" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!hit.count} onClick={() => area.current!.step(true)}><ArrowUp size={16} /></button>
        <button className="icon" aria-label="Next match" title="Next (Enter)" disabled={!hit.count} onClick={() => area.current!.step(false)}><ArrowDown size={16} /></button>
        <button className={`icon ${matchCase ? 'on' : ''}`} aria-label="Match case" title="Match case" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)}><CaseSensitive size={18} /></button>
        <button className={`icon ${swap ? 'on' : ''}`} aria-label="Replace" title="Replace (Ctrl+H)" aria-pressed={swap} onClick={() => setSwap(!swap)}><Replace size={16} /></button>
        {swap && <div className="swap"><input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Replace with" aria-label="Replace with" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); area.current!.replace(false) } }} />
          <button className="btn" disabled={!hit.count} onClick={() => area.current!.replace(false)}>Replace</button><button className="btn" disabled={!hit.count} onClick={() => { area.current!.replace(true); setNote('Replaced all matches.') }}>Replace all</button></div>}
        <button className="icon" aria-label="Close search" title="Close (Esc)" onClick={closeSearch}><X size={16} /></button>
      </div>}
      <div className="panes">
        <Editor ref={area} onFound={setHit} onChange={(t, typed) => { setText(t); if (typed) setNote('') }} />
        <div className="treebox">
          <div className="treehead"><span className="grow">{found ? 'Only matches are shown' : 'Tree'}</span>
            <button className="link" onClick={() => setOpenTo(openTo === 1 ? 1.5 : 1)}>Collapse</button><button className="link" onClick={() => setOpenTo(openTo === 6 ? 6.5 : 6)}>Expand</button></div>
          <div className="tree" role="tree" aria-label="JSON tree">
            {root ? found && !found.show.size ? <p className="muted pad">{hit.count ? 'The text on the left matches, but no single key or value does.' : 'No key or value matches.'}</p> : <Node key={`${openTo}`} n={root} path="$" depth={0} openTo={openTo} found={found} onCopy={onCopy} />
              : !err && format1 ? <div className="learn"><h3>You never need to paste here</h3>
                <ol><li>Select messy JSON in any app, such as a browser, a log or your editor.</li><li>Press <Keys value={format1} /></li><li>It opens here, formatted. What you had copied stays copied.</li></ol>
                <p>Try it now. Drag over this line, then press the keys:</p><code>{'{"name":"Zen","tags":["calm","sharp"],"ready":true}'}</code></div>
              : <Empty title={err ? 'Not valid JSON yet' : 'The tree appears here'}>{err ? 'Fix the marked spot, or try Unescape if this text has \\" in it.' : 'Click a key to copy its path. Hover a row to copy its value.'}</Empty>}
          </div>
        </div>
      </div>
      <div className={`status ${err ? 'bad' : ''}`} role="status">
        {err instanceof JsonError ? <><span>Line {err.line}, column {err.col}: {err.message}</span><button className="link" onClick={() => area.current!.goTo(err.pos)}>Go to it</button></>
          : <span>{note || (doc && 'repairs' in doc && doc.repairs.length ? `Readable, but not strict JSON. Format will fix it: ${doc.repairs.join(', ').toLowerCase()}.` : root ? 'Valid JSON' : '')}</span>}
        <span className="grow" />
        {doc && 'info' in doc && <span>{doc.info.keys.toLocaleString()} keys, {doc.info.depth} levels, {(new Blob([slow]).size / 1024).toFixed(1)} KB</span>}
      </div>
    </div>
  )
}
