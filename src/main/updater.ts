import { app, net } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { newer, parseRelease, type Release, type UpdateState } from '../shared/update'
import { dataPath, getSettings } from './store'

const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { updateFolder?: string; updateUrl?: string; appUserModelId?: string }
/**
 * Windows picks the taskbar logo by this id. Electron adds a Start menu shortcut for it when it shows a notification,
 * so a development run needs its own id, or the installed app gets the Electron logo.
 */
export const APP_ID = (pkg.appUserModelId ?? 'com.zenstrike.app') + (app.isPackaged ? '' : '.dev')

const sha512 = (p: string) => new Promise<string>((ok, no) => { const h = createHash('sha512'); createReadStream(p).on('data', (d) => h.update(d)).on('error', no).on('end', () => ok(h.digest('hex'))) })

const MAX = 600e6
const local = (u: URL) => ['127.0.0.1', 'localhost'].includes(u.hostname)
/** Only encrypted addresses, also after a redirect, so nobody on the network can swap the installer. */
async function download(url: string, signal: AbortSignal): Promise<Response> {
  const safe = (x: string) => { const u = new URL(x); return u.protocol === 'https:' || local(u) }
  if (!safe(url)) throw new Error('Updates must come from an https address.')
  let r: Response
  try { r = await net.fetch(url, { signal, credentials: 'omit', cache: 'no-store' }) } catch { throw new Error('The update server could not be reached. Check your internet connection.') }
  if (r.url && !safe(r.url)) throw new Error('Updates must come from an https address.')
  if (r.status === 404) throw new Error('No published version was found.')
  if (!r.ok || !r.body) throw new Error(`The update server answered ${r.status}. Try again later.`)
  return r
}

/** Watches the official releases, or a folder, for a newer installer and swaps the app for it. Nothing installs without a click. */
export class Updater {
  private release: Release | null = null
  private phase: UpdateState['phase'] = 'idle'
  private checking = false
  private last = 0
  private progress: number | null = null
  onChange: (s: UpdateState) => void = () => {}
  /** A copy run straight from the build folder counts too: updating installs the new version and opens that. */
  private supported = app.isPackaged && (!process.env.ZEN_STRIKE_DATA || existsSync(join(dirname(process.execPath), `Uninstall ${app.getName()}.exe`)))

  /** A folder wins when one is set. Otherwise it is the releases page built into the app. */
  private folder() { return getSettings().updateFolder.trim() || pkg.updateFolder || '' }
  get state(): UpdateState {
    const r = this.release
    return { supported: this.supported, source: this.folder() || (pkg.updateUrl ?? '').replace(/^https:\/\//, ''), phase: this.phase, progress: this.progress, next: r ? { version: r.version, notes: r.notes } : null }
  }

  private async look(): Promise<Release | null> {
    const dir = this.folder()
    let text: string
    if (dir) {
      if (!isAbsolute(dir)) throw new Error('Enter the full path of the update folder.')
      text = await readFile(join(dir, 'latest.json'), 'utf8').catch(() => { throw new Error('No update information was found in that folder.') })
    } else {
      if (!pkg.updateUrl) return null
      text = (await (await download(`${pkg.updateUrl}/latest/download/latest.json`, AbortSignal.timeout(30_000))).text()).slice(0, 10_000)
    }
    const r = parseRelease(text)
    return newer(r.version, app.getVersion()) ? r : null
  }

  /** Throws when the folder cannot be read, so a check the user asked for can say why. */
  async check(): Promise<UpdateState> {
    if (!this.supported) throw new Error('Updates work in the installed app only.')
    if (this.phase === 'idle') {
      this.last = Date.now()
      const before = this.release?.version
      try { this.release = await this.look() } catch (e) { this.release = null; throw e } finally { if (this.release?.version !== before) this.onChange(this.state) }
    }
    return this.state
  }

  private async fetchTo(r: Release, exe: string) {
    const stop = new AbortController()
    let timer = setTimeout(() => stop.abort(), 60_000), got = 0
    try {
      const res = await download(`${pkg.updateUrl}/download/v${r.version}/${encodeURIComponent(r.file)}`, stop.signal), size = Number(res.headers.get('content-length')) || 0
      const count = new Transform({ transform: (chunk: Buffer, _e, done) => {
        clearTimeout(timer)
        timer = setTimeout(() => stop.abort(), 60_000)
        got += chunk.length
        if (got > MAX) return done(new Error('too large'))
        const p = size ? Math.min(100, Math.floor((got / size) * 100)) : 0
        if (p !== this.progress) { this.progress = p; this.onChange(this.state) }
        done(null, chunk)
      } })
      await pipeline(Readable.fromWeb(res.body as never), count, createWriteStream(exe), { signal: stop.signal }).catch(() => { throw new Error('The download stopped before it was complete. Try again.') })
    } finally { clearTimeout(timer); this.progress = null; this.onChange(this.state) }
  }

  tick() {
    if (!this.supported || this.checking || this.phase !== 'idle' || Date.now() - this.last < (this.folder() ? 60_000 : 15 * 60_000)) return
    this.checking = true
    void this.check().catch(() => { /* being offline is normal */ }).finally(() => { this.checking = false })
  }

  /** The installer that brought this version in is no longer needed. */
  cleanUp() { void rm(dataPath('update'), { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }).catch(() => {}) }

  /** Resolves once the installer is running; the caller must then quit, because it waits for this app to close. */
  async install() {
    if (this.phase !== 'idle') throw new Error('The update is already starting.')
    this.phase = 'installing'
    this.onChange(this.state)
    try {
      const r = await this.look()
      if (!r) throw new Error('There is no newer version now.')
      const dir = dataPath('update'), exe = join(dir, r.file)
      await mkdir(dir, { recursive: true })
      if (!this.folder()) await this.fetchTo(r, exe)
      else await copyFile(join(this.folder(), r.file), exe).catch(() => { throw new Error('The new version could not be copied from the update folder.') })
      // The copy is what runs, so the copy is what gets checked.
      if (await sha512(exe) !== r.sha512) throw new Error('The new version is incomplete or was changed, so it was not installed. Try again in a minute.')
      await new Promise<void>((ok, no) => {
        const c = spawn(exe, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' })
        c.on('error', no)
        c.on('spawn', () => { c.unref(); ok() })
      })
    } catch (e) {
      this.phase = 'idle'
      this.onChange(this.state)
      throw e
    }
  }
}
