export type LaunchKind = 'vscode' | 'command' | 'app' | 'url'

export interface LaunchStep {
  id: string
  kind: LaunchKind
  name: string
  /** Folder/workspace file (vscode), working folder (command), executable (app) or address (url). */
  target: string
  command?: string
  /** Seconds to wait after the previous step started. */
  delay: number
  enabled: boolean
}

export interface Todo {
  id: string
  text: string
  done: boolean
  priority: 'low' | 'normal' | 'high'
  created: string
  completed?: string
  due?: string
}

export interface DailySettings {
  enabled: boolean
  time: string
  windowMinutes: number
  /** 0 = Sunday */
  days: number[]
  dayHours: number
  /** When work usually starts, such as 09:00. A run during the day only counts the hours since then. */
  startTime: string
  url: string
  project: string
  workspace: string
  /** Off: Claude never sees the titles of calendar meetings that are only drafted. */
  shareMeetings: boolean
  /** Draft tasks for calendar meetings. When off, a run does not read the calendar. */
  useMeetings: boolean
}

export interface Shortcuts {
  open: string
  format: string
  unescape: string
  todo: string
  note: string
}

export interface Settings {
  theme: 'system' | 'dark' | 'light'
  look: 'glass' | 'solid'
  /** Plays the logo animation when the window opens. */
  opening: boolean
  openAtLogin: boolean
  runLaunchAtLogin: boolean
  claudePath: string
  model: 'haiku' | 'sonnet' | 'opus'
  shortcuts: Shortcuts
  daily: DailySettings
  radar: { enabled: boolean; notify: boolean; minutes: number }
  /** Empty means the official GitHub releases. */
  updateFolder: string
}

export interface PlanTask {
  parent: number | null
  parentTitle?: string
  group: string
  category: string
  hours: number
  title: string
  description: string
  /** Drafted from the calendar. */
  meeting?: boolean
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string }

export type DailyPhase = 'idle' | 'gathering' | 'drafting' | 'ready' | 'creating' | 'done' | 'error'

export interface CreateResult { title: string; status: 'created' | 'skipped' | 'failed'; id?: number; detail: string }

export interface DailyState {
  date: string
  phase: DailyPhase
  plan: PlanTask[]
  chat: ChatTurn[]
  /** Hours the developer already logged in DevOps today. */
  loggedHours: number
  logged: { id: number; title: string; hours: number }[]
  dayHours: number
  /** Set when the draft was made before the day was over: the hours worked until then. */
  soFar?: number
  sources: { prompts: number; commits: number; worklog: number; stories: number; notes?: number; meetings?: number; changed?: number }
  results: CreateResult[]
  thinking: boolean
  /** Changes and forgotten work for a day that is already logged, waiting for a yes. */
  after?: After
  loggedAt?: number
  error?: string
}

/** What may be changed on a task that is already in DevOps. */
export interface TaskEdit { rev: number; title?: string; hours?: number; description?: string; group?: string; category?: string }
export interface After { chat: ChatTurn[]; edits: Record<number, TaskEdit>; adds: PlanTask[] }
export interface LoggedTask extends PlanTask {
  id: number
  rev: number
  url: string
  /** The description has formatting that plain text would lose, so it can only be edited in DevOps. */
  rich: boolean
}

export interface Note {
  id: string
  at: string
  text: string
  /** Written on a later day, so the time says nothing about the work. */
  late?: boolean
}
export interface DaySummary { day: string; hours: number; tasks: number; draft: boolean }
export interface ToolState { claude: string | null; signedIn: boolean; git: string | null; node: string | null }

export interface ProcInfo {
  id: string
  name: string
  status: 'waiting' | 'running' | 'opened' | 'exited' | 'failed' | 'stopped'
  code?: number | null
  startedAt?: number
}

export interface JsonHandoff { text: string; mode: 'format' | 'unescape'; source: 'selection' | 'clipboard' | 'empty'
  /** The helper that reads the selection could not start, usually because of security software. */
  blocked?: boolean }

export interface HotkeyStatus { action: keyof Shortcuts; accelerator: string; ok: boolean; reason?: string }

export interface BrainFile { path: string; name: string; scope: string; kind: 'memory' | 'instructions' | 'skill'; description: string; bytes: number; modified: number; editable: boolean }

export interface BrainOverview {
  root: string
  files: BrainFile[]
  projects: { slug: string; name: string; bytes: number; sessions: number; modified: number }[]
  temp: { count: number; bytes: number; sessions: number }
  context: { name: string; path: string; tokens: number; parts: { path: string; tokens: number }[] }[]
}

export interface HistoryHit { text: string; project: string; sessionId: string; timestamp: number; resumable: boolean }
