import { Notification } from 'electron'
import { fresh, needsMe, type Radar } from '../shared/radar'
import type { Ado } from './ado'
import { canNotify, getSettings, hasPat, load, save } from './store'

const blank = (): Radar => ({ updated: 0, loading: false, review: [], mine: [], builds: [] })
interface Saved { user?: string; seen?: string[] }

export class RadarWatch {
  state = blank()
  private next = 0
  private run = 0
  private shown = new Set<Notification>()
  onChange: (r: Radar) => void = () => {}
  onOpen: () => void = () => {}
  constructor(private ado: () => Ado) {}

  private set(p: Partial<Radar>) { this.state = { ...this.state, ...p }; this.onChange(this.state) }

  /** Forget everything after the token, address or project changes, so one account never sees another's list. */
  reset() { this.run++; this.next = 0; this.state = blank(); this.onChange(this.state) }

  tick(now = Date.now()) {
    const s = getSettings()
    if (s.radar.enabled && hasPat() && s.daily.url && now >= this.next && !this.state.loading) void this.refresh()
  }

  async refresh() {
    if (this.state.loading) return
    const run = ++this.run, cfg = getSettings().radar
    this.next = Date.now() + cfg.minutes * 60_000
    this.set({ loading: true })
    try {
      const { user, ...found } = await this.ado().radar()
      if (run !== this.run) return
      this.set({ ...found, updated: Date.now(), loading: false, error: undefined, buildError: found.buildError })
      const saved = load<Saved>('radar.json', {})
      const f = fresh(this.state, saved.user === user ? saved.seen : undefined)
      save('radar.json', { user, seen: f.seen })
      if (cfg.notify && f.alerts.length) this.notify(f.alerts.length > 3 ? [{ title: `${f.alerts.length} new things on your radar`, body: `${needsMe(this.state)} need you now` }] : f.alerts)
    } catch (e) { if (run === this.run) this.set({ loading: false, error: (e as Error).message }) }
  }

  private notify(items: { title: string; body: string }[]) {
    if (!canNotify()) return
    for (const i of items) {
      const n = new Notification(i)
      this.shown.add(n) // keeps it alive, so a click still works
      n.on('click', () => { this.shown.delete(n); this.onOpen() })
      n.on('close', () => this.shown.delete(n))
      n.show()
    }
  }
}
