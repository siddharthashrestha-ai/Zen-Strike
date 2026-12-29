export interface Release { version: string; file: string; sha512: string; notes: string }
export interface UpdateState {
  /** Only the installed app can replace itself. */
  supported: boolean
  /** Where new versions come from, in words. */
  source: string
  phase: 'idle' | 'installing'
  /** Percent downloaded, or null when nothing is downloading. */
  progress: number | null
  next: { version: string; notes: string } | null
}

const parts = (v: string) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null)
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

/** Checks latest.json before anything in it is used. The installer must sit next to it. */
export function parseRelease(text: string): Release {
  let r: Partial<Release> | null = null
  try { r = JSON.parse(text) } catch { /* reported below */ }
  if (!r || typeof r.version !== 'string' || !parts(r.version) || typeof r.file !== 'string' || !/^[\w .-]+\.exe$/i.test(r.file) || typeof r.sha512 !== 'string' || !/^[0-9a-f]{128}$/i.test(r.sha512)) throw new Error('The information about the newest version is damaged.')
  return { version: r.version, file: r.file, sha512: r.sha512.toLowerCase(), notes: typeof r.notes === 'string' ? r.notes.slice(0, 300) : '' }
}
