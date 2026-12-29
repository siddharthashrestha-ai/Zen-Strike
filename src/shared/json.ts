/**
 * Lossless JSON tools. Numbers keep their exact source text, because JSON.parse silently rounds integers above
 * 2^53 (a .NET long id would change value). Duplicate keys and key order are kept too.
 */
export type JNode =
  | { t: 'obj'; entries: { key: string; value: JNode }[] }
  | { t: 'arr'; items: JNode[] }
  | { t: 'str'; v: string }
  | { t: 'num'; raw: string }
  | { t: 'lit'; v: 'true' | 'false' | 'null' }

export class JsonError extends Error {
  constructor(message: string, public pos: number, public line: number, public col: number) { super(message) }
}

export interface ParseResult { root: JNode; repairs: string[] }

const MAX_DEPTH = 1500

export function parse(src: string, tolerant = true): ParseResult {
  let i = src.charCodeAt(0) === 0xfeff ? 1 : 0
  const repairs = new Set<string>()

  const fail = (msg: string, at = i): never => {
    const before = src.slice(0, at)
    const line = before.split('\n').length
    throw new JsonError(msg, at, line, at - before.lastIndexOf('\n'))
  }
  const fix = (what: string, at = i) => { if (!tolerant) fail(what, at); repairs.add(what) }

  const ws = () => {
    for (;;) {
      const c = src[i]
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') i++
      else if (c === '\u00a0') { fix('Removed non-breaking spaces'); i++ }
      else if (c === '/' && src[i + 1] === '/') { fix('Removed comments'); while (i < src.length && src[i] !== '\n') i++ }
      else if (c === '/' && src[i + 1] === '*') {
        fix('Removed comments')
        const end = src.indexOf('*/', i + 2)
        if (end < 0) fail('This comment is never closed')
        i = end + 2
      } else return
    }
  }

  const str = (): string => {
    const q = src[i], start = i
    if (q === "'") fix('Changed single quotes to double quotes')
    i++
    let out = ''
    for (;;) {
      if (i >= src.length) fail('This text is never closed', start)
      const c = src[i]
      if (c === q) { i++; return out }
      if (c === '\\') {
        const e = src[i + 1]
        const simple: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }
        if (e === 'u') {
          const hex = src.slice(i + 2, i + 6)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('\\u needs four hex digits')
          out += String.fromCharCode(parseInt(hex, 16)); i += 6
        } else if (e !== undefined && Object.hasOwn(simple, e)) { out += simple[e]; i += 2 }
        else if (e === "'") { fix("Fixed \\' escapes"); out += "'"; i += 2 }
        else fail(`\\${e ?? ''} is not a valid escape`)
        continue
      }
      if (c < ' ') fix('Escaped raw line breaks or tabs inside text')
      out += c; i++
    }
  }

  const value = (depth: number): JNode => {
    if (depth > MAX_DEPTH) fail('This JSON is nested too deeply')
    ws()
    const c = src[i]
    if (c === undefined) fail('The JSON ends too early')
    if (c === '{') {
      i++
      const entries: { key: string; value: JNode }[] = []
      for (;;) {
        ws()
        if (src[i] === '}') { i++; return { t: 'obj', entries } }
        let key: string
        if (src[i] === '"' || src[i] === "'") key = str()
        else {
          const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 200))
          if (!m) return fail(src[i] === undefined ? 'A { is never closed' : 'Expected a property name')
          fix('Added quotes around property names')
          key = m[0]; i += key.length
        }
        ws()
        if (src[i] !== ':') fail(`Expected : after "${key.slice(0, 40)}"`)
        i++
        entries.push({ key, value: value(depth + 1) })
        ws()
        if (src[i] === ',') { const at = i++; ws(); if (src[i] === '}') fix('Removed trailing commas', at) }
        else if (src[i] !== '}') fail(src[i] === undefined ? 'A { is never closed' : 'Expected , or }')
      }
    }
    if (c === '[') {
      i++
      const items: JNode[] = []
      for (;;) {
        ws()
        if (src[i] === ']') { i++; return { t: 'arr', items } }
        items.push(value(depth + 1))
        ws()
        if (src[i] === ',') { const at = i++; ws(); if (src[i] === ']') fix('Removed trailing commas', at) }
        else if (src[i] !== ']') fail(src[i] === undefined ? 'A [ is never closed' : 'Expected , or ]')
      }
    }
    if (c === '"' || c === "'") return { t: 'str', v: str() }
    const word = /^[^\s,:{}[\]"'/]+/.exec(src.slice(i, i + 4096))?.[0] ?? ''
    if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(word)) { i += word.length; return { t: 'num', raw: word } }
    if (word === 'true' || word === 'false' || word === 'null') { i += word.length; return { t: 'lit', v: word } }
    if (word === 'True' || word === 'False' || word === 'None' || word === 'undefined' || word === 'NaN') {
      fix(`Changed ${word} to JSON`)
      i += word.length
      return { t: 'lit', v: word === 'True' ? 'true' : word === 'False' ? 'false' : 'null' }
    }
    return fail(word ? `Unexpected ${word.slice(0, 30)}` : `Unexpected ${c}`)
  }

  const root = value(0)
  ws()
  if (i < src.length) fail('Extra content after the JSON ends')
  return { root, repairs: [...repairs] }
}

export function print(n: JNode, indent: number | '\t' = 2): string {
  const unit = indent === '\t' ? '\t' : ' '.repeat(indent)
  const nl = unit ? '\n' : '', sep = unit ? ': ' : ':'
  const out: string[] = []
  const walk = (x: JNode, pad: string) => {
    if (x.t === 'str') out.push(JSON.stringify(x.v))
    else if (x.t === 'num') out.push(x.raw)
    else if (x.t === 'lit') out.push(x.v)
    else {
      const arr = x.t === 'arr'
      const len = arr ? x.items.length : x.entries.length
      if (!len) { out.push(arr ? '[]' : '{}'); return }
      const inner = pad + unit
      out.push(arr ? '[' : '{')
      for (let k = 0; k < len; k++) {
        out.push(k ? ',' : '', nl, inner)
        if (arr) walk(x.items[k], inner)
        else { const e = x.entries[k]; out.push(JSON.stringify(e.key), sep); walk(e.value, inner) }
      }
      out.push(nl, pad, arr ? ']' : '}')
    }
  }
  walk(n, '')
  return out.join('')
}

export function sortKeys(n: JNode): JNode {
  if (n.t === 'arr') return { t: 'arr', items: n.items.map(sortKeys) }
  if (n.t === 'obj') {
    return { t: 'obj', entries: n.entries.map((e) => ({ key: e.key, value: sortKeys(e.value) })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) }
  }
  return n
}

export const escapeText = (s: string) => JSON.stringify(s).slice(1, -1)

const isContainer = (n: JNode) => n.t === 'obj' || n.t === 'arr'
const tryParse = (s: string): ParseResult | null => { try { return parse(s) } catch { return null } }

/** Undo string escaping until real JSON (or plain text) appears. Handles text with or without its outer quotes. */
export function unescapeText(input: string): { text: string; layers: number } {
  let cur = input.trim(), layers = 0
  while (layers < 10) {
    const p = tryParse(cur)
    if (p && p.root.t !== 'str') break
    let next: string
    if (p && p.root.t === 'str') next = p.root.v
    else {
      // Strip outer quotes, but not a final quote that is itself escaped.
      const body = cur.replace(/^"/, '').replace(/(?<!\\)((?:\\\\)*)"$/, '$1')
      if (!/\\["\\/bfnrtu]/.test(body)) break
      try {
        // Protect bare quotes and raw line breaks so partly escaped text still decodes.
        const safe = body.replace(/\\[\s\S]|["\n\r\t]/g, (m) => (m.length > 1 ? m : m === '"' ? '\\"' : m === '\n' ? '\\n' : m === '\r' ? '\\r' : '\\t'))
        next = JSON.parse(`"${safe}"`)
      } catch { break }
    }
    if (next === cur) break
    cur = next; layers++
  }
  return { text: cur, layers }
}

/** Replace string values that themselves contain JSON objects or arrays with the parsed value. */
export function expandNested(n: JNode, count = { n: 0 }): { root: JNode; expanded: number } {
  const walk = (x: JNode, depth: number): JNode => {
    if (x.t === 'arr') return { t: 'arr', items: x.items.map((c) => walk(c, depth)) }
    if (x.t === 'obj') return { t: 'obj', entries: x.entries.map((e) => ({ key: e.key, value: walk(e.value, depth) })) }
    if (x.t === 'str' && depth < 10 && /^\s*(?:[[{]|"\s*[[{\\])/.test(x.v)) {
      let p: ParseResult | null = null
      try { p = parse(x.v, false) } catch { /* ordinary text */ }
      if (p && (isContainer(p.root) || p.root.t === 'str')) {
        const inner = walk(p.root, depth + 1)
        if (isContainer(inner)) { count.n++; return inner }
      }
    }
    return x
  }
  return { root: walk(n, 0), expanded: count.n }
}

export function stats(n: JNode) {
  let keys = 0, values = 0, depth = 0
  const walk = (x: JNode, d: number) => {
    if (d > depth) depth = d
    if (x.t === 'obj') { keys += x.entries.length; x.entries.forEach((e) => walk(e.value, d + 1)) }
    else if (x.t === 'arr') x.items.forEach((c) => walk(c, d + 1))
    else values++
  }
  walk(n, 0)
  return { keys, values, depth }
}

export const childPath = (path: string, key: string | number) =>
  typeof key === 'number' ? `${path}[${key}]` : /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`
