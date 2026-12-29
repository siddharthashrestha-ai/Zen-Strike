import { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, shell, Tray, dialog } from 'electron'
import { join } from 'node:path'
import type { HotkeyStatus, JsonHandoff, Shortcuts } from '../shared/types'
import { createApi, type Host } from './api'
import { captureSelection, startCapture, stopCapture } from './capture'
import { Daily } from './daily'
import { registerHotkeys } from './hotkeys'
import { Launcher } from './launcher'
import { Fixer } from './fixer'
import { RadarWatch } from './radar'
import { needsMe } from '../shared/radar'
import { canNotify, getSettings, getSteps } from './store'
import { APP_ID, Updater } from './updater'

if (process.env.ZEN_STRIKE_DATA) app.setPath('userData', process.env.ZEN_STRIKE_DATA)
app.setAppUserModelId(APP_ID)
const res = (f: string) => (app.isPackaged ? join(process.resourcesPath, f) : join(app.getAppPath(), 'build', f))

let main: BrowserWindow | null = null
let popup: BrowserWindow | null = null
let tray: Tray | null = null
let hud: BrowserWindow | null = null
let quitting = false
let handoff: JsonHandoff | null = null
let keys: HotkeyStatus[] = []

const send = (event: string, ...args: unknown[]) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(event, ...args))
const bg = () => (nativeTheme.shouldUseDarkColors ? '#0c0e14' : '#e4e1da')

/** Known before the first paint, so the window never flashes the wrong look. */
const look = () => { const s = getSettings(); return { theme: s.theme, look: s.look, opening: s.opening ? '1' : '0' } }

function create(opts: Electron.BrowserWindowConstructorOptions, page: string) {
  const w = new BrowserWindow({
    show: false, backgroundColor: bg(), icon: res('icon.ico'), ...opts,
    webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}?${new URLSearchParams(look())}#${page}`)
  else void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: page, query: look() })
  return w
}

function show(page?: string) {
  if (!main) {
    main = create({ width: 1240, height: 820, minWidth: 860, minHeight: 560, title: 'Zen Strike', titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#a9adba' : '#555a68', height: 40 } }, page ?? 'home')
    main.once('ready-to-show', () => main?.show())
    main.on('close', (e) => { if (!quitting) { e.preventDefault(); main?.hide() } })
    main.on('closed', () => { main = null })
    return
  }
  if (page) main.webContents.send('goto', page)
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
}

function openPopup(kind: 'daily' | 'boot' | 'quick' | 'note') {
  popup?.destroy()
  const quick = kind === 'quick' || kind === 'note'
  const [width, height] = kind === 'daily' ? [440, 540] : kind === 'boot' ? [400, 210] : kind === 'note' ? [600, 168] : [560, 72]
  const area = (quick ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : screen.getPrimaryDisplay()).workArea
  const x = quick ? area.x + Math.round((area.width - width) / 2) : area.x + area.width - width - 16
  const y = quick ? area.y + Math.round(area.height * 0.22) : area.y + area.height - height - 16
  const w = create({ width, height, x, y, frame: false, resizable: false, maximizable: false, minimizable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Zen Strike' }, `popup-${kind}`)
  popup = w
  // The end-of-day card must not steal the keyboard while someone is typing.
  w.once('ready-to-show', () => (quick ? (w.show(), w.focus()) : w.showInactive()))
  if (quick) w.on('blur', () => { if (!w.isDestroyed()) w.close() })
  w.on('closed', () => { if (popup === w) popup = null })
}

/** Shows what a two-step shortcut is waiting for. It can never take the keyboard from the app in front. */
function warmHud() {
  if (hud) return hud
  const w = create({ width: 420, height: 58, frame: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Zen Strike' }, 'popup-hint')
  w.setIgnoreMouseEvents(true)
  w.on('closed', () => { if (hud === w) hud = null })
  return (hud = w)
}
function hint(text: string | null) {
  if (!text) return hud?.hide()
  const w = warmHud(), a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  w.setPosition(a.x + Math.round((a.width - 420) / 2), a.y + Math.round(a.height * 0.8))
  const go = () => { w.webContents.send('hint', text); w.showInactive() }
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go()
}

const daily = () => (dailyInstance ??= new Daily())
let dailyInstance: Daily | undefined
const launcher = new Launcher()

async function hotkey(action: keyof Shortcuts) {
  if (action === 'open') return main?.isVisible() && main.isFocused() ? main.hide() : show()
  if (action === 'todo') return openPopup('quick')
  if (action === 'note') return openPopup('note')
  const got = await captureSelection(action, res('capture.ps1'))
  if (!got) return
  handoff = got
  show('json')
  send('handoff')
}

function applySettings() {
  const s = getSettings()
  nativeTheme.themeSource = s.theme
  main?.setTitleBarOverlay({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#a9adba' : '#555a68', height: 40 })
  keys = registerHotkeys(s.shortcuts, (a) => void hotkey(a), hint)
  // Only the installed app may register itself; a development or test run would replace the real entry.
  if (app.isPackaged && !process.env.ZEN_STRIKE_DATA) app.setLoginItemSettings({ openAtLogin: s.openAtLogin, args: ['--boot'] })
  send('settings')
  if (dailyInstance) send('daily', dailyInstance.state)
}

function quit() {
  const n = launcher.runningCount()
  if (n) {
    const r = dialog.showMessageBoxSync({ type: 'question', title: 'Quit Zen Strike', message: `Quit and stop ${n} running ${n === 1 ? 'command' : 'commands'}?`, detail: 'Your dev servers started from Zen Strike will end.', buttons: ['Quit and stop them', 'Keep running'], defaultId: 1, cancelId: 1 })
    if (r === 1) return
  }
  app.quit()
}

/** One click to a newer version. Asks first only when the restart would stop or lose something. */
async function update(updater: Updater, unsaved: boolean, busy: boolean) {
  if (busy) throw new Error('Zen Strike is in the middle of something. Update when it has finished.')
  const n = launcher.runningCount()
  const lost = [n && `${n} running ${n === 1 ? 'command' : 'commands'} started from Zen Strike will stop.`, unsaved && 'Text you have not saved on the JSON or Claude brain page will be cleared.'].filter(Boolean)
  if (lost.length) {
    const o = { type: 'question' as const, title: 'Update Zen Strike', message: 'Update and restart now?', detail: lost.join('\n'), buttons: ['Update now', 'Not now'], defaultId: 1, cancelId: 1 }
    if ((await (main ? dialog.showMessageBox(main, o) : dialog.showMessageBox(o))).response === 1) return
  }
  await updater.install()
  app.quit()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => show())
  app.on('window-all-closed', () => { /* stays in the tray */ })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => { launcher.stopAllSync(); stopCapture() })

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    const d = daily()
    d.onChange = (s) => send('daily', s)
    d.onReady = () => {
      if (main?.isVisible() && main.isFocused()) return show('daily')
      openPopup('daily')
    }
    launcher.onChange = (p) => send('procs', p)
    launcher.onLog = (id, chunk) => send('log', id, chunk)

    const radar = new RadarWatch(() => d.ado())
    radar.onChange = (r) => { send('radar', r); tray?.setToolTip(needsMe(r) ? `Zen Strike: ${needsMe(r)} on your radar` : 'Zen Strike') }
    radar.onOpen = () => show('radar')

    const fixer = new Fixer(() => d.ado())
    fixer.onChange = () => send('fix')
    fixer.onApplied = () => void radar.refresh()

    const updater = new Updater()
    updater.onChange = (s) => send('update', s)
    updater.cleanUp()

    const host: Host = {
      daily: d, launcher, radar, fixer, updater,
      update: (unsaved) => update(updater, unsaved, ['gathering', 'drafting', 'creating'].includes(d.state.phase) || d.state.thinking || fixer.busy), main: () => main, show, applySettings,
      closePopups: () => popup?.close(),
      hotkeys: () => keys,
      takeHandoff: () => { const x = handoff; handoff = null; return x },
      todosChanged: () => send('todos'),
      notesChanged: () => send('notes'),
      toolsChanged: () => send('tools'),
      suspendKeys: (on) => { if (on) registerHotkeys({ open: '', format: '', unescape: '', todo: '', note: '' }, () => {}); else applySettings() }
    }
    const api = createApi(host) as unknown as Record<string, (...a: unknown[]) => unknown>
    ipcMain.handle('zen', async (e, name: string, args: unknown[]) => {
      // Only our own top-level pages may call in.
      if (e.senderFrame !== e.sender.mainFrame || !Object.hasOwn(api, name)) throw new Error('Not allowed')
      try { return { ok: await api[name](...args) } } catch (err) { return { error: err instanceof Error ? err.message : String(err) } }
    })

    applySettings()
    startCapture(res('capture.ps1'))
    tray = new Tray(nativeImage.createFromPath(res('icon.ico')))
    tray.setToolTip('Zen Strike')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Zen Strike', click: () => show() }, { label: "Log today's work", click: () => show('daily') }, { label: 'PR Radar', click: () => show('radar') },
      { label: 'Start my workspace', click: () => { show('launch'); void launcher.runAll(getSteps()) } }, { type: 'separator' }, { label: 'Quit', click: quit }]))
    tray.on('click', () => show())

    if (process.argv.includes('--boot')) {
      if (getSettings().runLaunchAtLogin && getSteps().some((s) => s.enabled)) openPopup('boot')
    } else show()

    // Made ahead of time, so the hint of a two-step shortcut appears at once.
    setTimeout(() => { if (Object.values(getSettings().shortcuts).some((s) => s.includes(','))) warmHud() }, 3000)
    setInterval(() => { d.tick(); radar.tick(); updater.tick() }, 15_000)
    d.tick()
    radar.tick()
    updater.tick()
    const bad = keys.filter((k) => !k.ok)
    if (bad.length && canNotify()) new Notification({ title: 'A shortcut is not working', body: bad.map((b) => `${b.accelerator}: ${b.reason}`).join('\n') }).show()
  })
}
