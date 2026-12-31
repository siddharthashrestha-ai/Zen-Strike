import { app, clipboard, dialog, shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { After, HotkeyStatus, JsonHandoff, LaunchStep, PlanTask, Settings, Todo } from '../shared/types'
import { dayKey, minutesOf, openDays } from '../shared/schedule'
import * as brain from './brain'
import { cleanLink, readMeetings } from './calendar'
import { findClaude, testClaude } from './claude'
import type { Daily } from './daily'
import type { Fixer } from './fixer'
import type { RadarWatch } from './radar'
import type { Updater } from './updater'
import type { Launcher } from './launcher'
import { disableLegacy, importLegacy, legacyStatus } from './legacy'
import { checkTools, installTool, signInClaude } from './tools'
import { getNotes, getSettings, getSteps, getTodos, hasCalendar, hasPat, setCalendar, setNotes, setPat, setSettings, setSteps, setTodos } from './store'

export interface Host {
  daily: Daily
  launcher: Launcher
  radar: RadarWatch
  fixer: Fixer
  updater: Updater
  update(unsaved: boolean): Promise<void>
  main(): BrowserWindow | null
  show(page?: string): void
  closePopups(): void
  applySettings(): void
  hotkeys(): HotkeyStatus[]
  takeHandoff(): JsonHandoff | null
  todosChanged(): void
  notesChanged(): void
  toolsChanged(): void
  suspendKeys(on: boolean): void
}

const has = async (dir: string, test: (n: string) => boolean) => (await readdir(dir).catch(() => [])).some(test)

export function createApi(h: Host) {
  const step = (s: Partial<LaunchStep> & Pick<LaunchStep, 'kind' | 'name' | 'target'>): LaunchStep => ({ id: randomUUID(), delay: 0, enabled: true, ...s })
  let tools: ReturnType<typeof checkTools> | undefined
  let updated = process.argv.includes('--updated')
  return {
    getSettings: () => ({ settings: getSettings(), hasPat: hasPat(), hasCalendar: hasCalendar(), hotkeys: h.hotkeys(), version: app.getVersion(), packaged: app.isPackaged }),
    saveSettings: (s: Settings) => {
      if (minutesOf(s.daily.time) === null) throw new Error('Use a 24-hour time such as 17:50.')
      if (!(s.daily.dayHours >= 0.5 && s.daily.dayHours <= 24)) throw new Error('Day hours must be between 0.5 and 24.')
      if (minutesOf(s.daily.startTime) === null) throw new Error('Use a 24-hour time such as 09:00 for the start of your day.')
      if (!(s.radar.minutes >= 2 && s.radar.minutes <= 240)) throw new Error('Check for pull requests every 2 to 240 minutes.')
      const old = getSettings().daily
      setSettings(s)
      if (old.url !== s.daily.url || old.project !== s.daily.project) h.radar.reset()
      const d = s.daily
      const change = old.time !== d.time ? 'time' : old.enabled !== d.enabled ? 'on' : old.days.join() !== d.days.join() ? 'days' : null
      if (change) h.daily.rearm(change)
      h.applySettings()
    },
    update: () => h.updater.state,
    updateCheck: () => h.updater.check(),
    updateNow: (unsaved: boolean) => h.update(unsaved),
    /** True once, right after an update brought this version in. */
    justUpdated: () => { const x = updated; updated = false; return x },
    savePat: (pat: string) => { setPat(pat.trim()); h.radar.reset() },
    /** Saved only when it works. Answers how many meetings the calendar has today, also those still to come. */
    saveCalendar: async (link: string) => {
      if (!link.trim()) { setCalendar(''); return 0 }
      const url = cleanLink(link), found = await readMeetings(dayKey(new Date()), Infinity, url)
      setCalendar(url)
      return found.length
    },
    testDevOps: async () => h.daily.ado().me(),
    testClaude: () => testClaude(),
    legacy: () => legacyStatus(),
    importLegacy: () => { importLegacy(); h.radar.reset(); h.applySettings() },
    disableLegacy: () => disableLegacy(),

    todos: () => getTodos(),
    saveTodos: (t: Todo[]) => { setTodos(t); h.todosChanged() },
    addTodo: (text: string, priority: Todo['priority'] = 'normal') => {
      if (!text.trim()) return
      setTodos([{ id: randomUUID(), text: text.trim().slice(0, 500), done: false, priority, created: new Date().toISOString() }, ...getTodos()])
      h.todosChanged()
    },

    notes: (day?: string) => getNotes(day ?? dayKey(new Date())),
    addNote: (text: string, day?: string) => {
      if (!text.trim()) return
      const late = !!day && day !== dayKey(new Date())
      if (late && !openDays().includes(day)) throw new Error('That day is closed.')
      setNotes([{ id: randomUUID(), at: (late ? new Date(`${day}T12:00`) : new Date()).toISOString(), text: text.trim().slice(0, 1000), ...(late && { late }) }, ...getNotes()])
      h.notesChanged()
    },
    removeNote: (id: string) => { setNotes(getNotes().filter((n) => n.id !== id)); h.notesChanged() },

    tools: (again = false) => { if (again) tools = undefined; return (tools ??= checkTools()) },
    installTool: (t: string) => installTool(t).finally(() => { tools = undefined; h.toolsChanged() }),
    signInClaude: () => signInClaude(),

    steps: () => getSteps(),
    saveSteps: (s: LaunchStep[]) => setSteps(s),
    procs: () => h.launcher.list(),
    log: (id: string) => h.launcher.log(id),
    runAll: () => { h.closePopups(); void h.launcher.runAll(getSteps()) },
    runStep: (id: string) => { const s = getSteps().find((x) => x.id === id); if (s) return h.launcher.run(s) },
    stopStep: (id: string) => h.launcher.stop(id),
    cancelWaiting: () => h.launcher.cancelWaiting(),
    /** Looks for the projects inside a workspace and proposes steps; nothing runs until the user presses start. */
    suggestSteps: async (workspace: string): Promise<LaunchStep[]> => {
      if (!existsSync(workspace)) throw new Error('That folder does not exist.')
      const out = [step({ kind: 'vscode', name: 'Main workspace', target: workspace })]
      const run: LaunchStep[] = []
      for (const d of (await readdir(workspace, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith('.') && x.name !== 'node_modules')) {
        const p = join(workspace, d.name)
        if (!existsSync(join(p, '.git'))) continue
        out.push(step({ kind: 'vscode', name: d.name, target: p, delay: 2 }))
        if (existsSync(join(p, 'angular.json'))) run.push(step({ kind: 'command', name: 'Angular UI', target: p, command: 'node --max-old-space-size=8192 node_modules/@angular/cli/bin/ng serve', delay: 5 }))
        for (const s of await readdir(p, { withFileTypes: true })) {
          if (s.isDirectory() && /WebApi$/i.test(s.name) && await has(join(p, s.name), (n) => n.endsWith('.csproj'))) run.push(step({ kind: 'command', name: '.NET API', target: join(p, s.name), command: 'dotnet run', delay: 5 }))
        }
        if (await has(p, (n) => n.endsWith('.sln'))) for (const s of await readdir(p, { withFileTypes: true })) if (s.isDirectory() && await has(join(p, s.name), (n) => n.endsWith('.sqlproj'))) run.push(step({ kind: 'command', name: 'Database build', target: join(p, s.name), command: 'dotnet build', delay: 5, enabled: false }))
      }
      return [...out, ...run]
    },

    /** Every day-based call takes the day last. Without one it means today. */
    daily: (day?: string) => h.daily.get(day),
    /** The same time was set again, so it should run at that time today if it is still ahead. */
    dailyRearm: () => h.daily.rearm('time'),
    dailyRecent: () => h.daily.recent(),
    dailyOpen: (day?: string) => h.daily.openLogged(day),
    dailyNext: () => h.daily.next(),
    dailyWeek: () => h.daily.week(),
    dailyDraft: (day?: string) => h.daily.draft(day),
    dailyChat: (t: string, day?: string) => h.daily.chat(t.slice(0, 4000), day),
    dailyLogged: (day?: string) => h.daily.logged(day),
    dailyRevise: (t: string, day?: string) => h.daily.revise(t.trim().slice(0, 4000), day),
    dailyEditAfter: (e: After['edits'], a: PlanTask[], day?: string) => h.daily.editAfter(e, a, day),
    dailySaveAfter: (e: After['edits'], a: PlanTask[], day?: string) => h.daily.saveAfter({ edits: e, adds: a }, day),
    dailyEdit: (p: PlanTask[], day?: string) => h.daily.edit(p, day),
    dailyHours: (n: number, day?: string) => h.daily.setDayHours(n, day),
    dailyApprove: (p: PlanTask[], day?: string) => h.daily.approve(p, day),
    dailySnooze: (m: number) => { h.daily.snooze(m); h.closePopups() },
    dailySkip: () => { h.daily.skip(); h.closePopups() },

    radar: () => h.radar.state,
    radarRefresh: () => h.radar.refresh(),
    fixes: () => h.fixer.list(),
    fix: (pr: number) => h.fixer.get(pr).state,
    fixOpen: (pr: number) => h.fixer.get(pr).open(),
    fixStart: (pr: number) => h.fixer.get(pr).start(),
    fixChat: (pr: number, t: string) => h.fixer.get(pr).chat(t.slice(0, 4000)),
    fixSavePr: (pr: number, v: number, id: string, title: string, description: string) => h.fixer.get(pr).savePr(v, id, title, description),
    fixPush: (pr: number, v: number, ids: string[], message: string) => h.fixer.get(pr).push(v, ids, message),
    fixLocal: (pr: number, v: number, ids: string[]) => h.fixer.get(pr).applyLocal(v, ids),
    openDevOps: (url: string) => {
      const u = new URL(url)
      if (u.origin !== new URL(getSettings().daily.url).origin) throw new Error('That link is not on your DevOps server.')
      return shell.openExternal(u.href)
    },

    brain: () => brain.overview(),
    brainRead: (p: string) => brain.readBrain(p),
    brainWrite: (p: string, before: string, t: string) => brain.writeBrain(p, before, t),
    createSkill: (n: string, d: string, b: string) => brain.createSkill(n, d, b),
    cleanTemp: () => brain.cleanTemp(),
    history: (q: string) => brain.searchHistory(q),
    resume: async (project: string, id: string) => brain.resumeSession(project, id, await findClaude()),
    reveal: (p: string) => { if (existsSync(p)) shell.showItemInFolder(p) },

    /** Off while the user records a new shortcut, so the old one does not fire. */
    suspendKeys: (on: boolean) => h.suspendKeys(on),
    takeHandoff: () => h.takeHandoff(),
    copy: (t: string) => clipboard.writeText(t),
    paste: () => clipboard.readText(),
    pickFolder: async () => (await dialog.showOpenDialog(h.main()!, { properties: ['openDirectory'] })).filePaths[0] ?? null,
    pickFile: async () => (await dialog.showOpenDialog(h.main()!, { properties: ['openFile'] })).filePaths[0] ?? null,
    pickProgram: async () => (await dialog.showOpenDialog(h.main()!, { properties: ['openFile'], filters: [{ name: 'Program', extensions: ['exe'] }] })).filePaths[0] ?? null,
    show: (page?: string) => { h.closePopups(); h.show(page) },
    closePopup: () => h.closePopups()
  }
}
export type Api = ReturnType<typeof createApi>
