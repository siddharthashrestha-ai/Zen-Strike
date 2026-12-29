import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, Braces, Brain as BrainIcon, House, GitPullRequest, LoaderCircle, ListChecks, NotebookPen, Rocket, Settings as Gear } from 'lucide-react'
import { needsMe } from '../../shared/radar'
import { api, useData, useEvent } from './api'
import { Backdrop, Logo, Splash, Toast } from './ui'
import { Home } from './pages/Home'
import { RadarPage } from './pages/Radar'
import { Launch } from './pages/Launch'
import { Todos } from './pages/Todos'
import { Json } from './pages/Json'
import { DailyPage } from './pages/Daily'
import { Brain } from './pages/Brain'
import { SettingsPage } from './pages/Settings'
import { BootPopup, DailyPopup, HintPopup, NotePopup, QuickPopup } from './pages/Popups'
import './style.css'

const PAGES = [
  ['home', 'Home', House], ['daily', 'Daily log', NotebookPen], ['radar', 'PR Radar', GitPullRequest], ['launch', 'Launchpad', Rocket], ['todos', 'To-dos', ListChecks],
  ['json', 'JSON', Braces], ['brain', 'Claude brain', BrainIcon], ['settings', 'Settings', Gear]] as const
const first = new URLSearchParams(location.search)
export type Page = (typeof PAGES)[number][0]

function App({ start }: { start: string }) {
  const [page, setPage] = useState<Page>(PAGES.some((p) => p[0] === start) ? (start as Page) : 'home')
  const [toast, setToast] = useState<{ text: string; bad?: boolean }>()
  const [radar] = useData(api.radar, 'radar')
  const [update] = useData(api.update, 'update')
  const installing = update?.phase === 'installing'
  const waiting = radar ? needsMe(radar) : 0
  const [intro, setIntro] = useState(() => first.get('opening') !== '0' && !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const endIntro = useCallback(() => setIntro(false), [])
  useEffect(() => { document.documentElement.classList.toggle('intro', intro) }, [intro])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const say = useCallback((text: string, bad?: boolean) => {
    clearTimeout(timer.current)
    setToast({ text, bad })
    timer.current = setTimeout(() => setToast(undefined), bad ? 9000 : 3000)
  }, [])
  useEvent('goto', (p: Page) => setPage(p))
  useEffect(() => { void api.justUpdated().then(async (yes) => { if (yes) say(`Zen Strike is now version ${(await api.getSettings()).version}.`) }) }, [say])
  const install = () => {
    const json = document.querySelector('.cm') as (Element & { editorView?: { state: { doc: { length: number } } } }) | null
    api.updateNow(page === 'brain' || !!json?.editorView?.state.doc.length).catch((e) => say(e.message, true))
  }
  const [last, rest] = [PAGES[PAGES.length - 1], PAGES.slice(0, -1)]
  const item = ([id, label, Icon]: (typeof PAGES)[number]) => <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}><Icon size={17} />{label}{id === 'radar' && waiting > 0 && <span className="count" aria-label={`${waiting} need you`}>{waiting}</span>}</button>
  return (
    <Toast.Provider value={say}>
      {intro && <Splash done={endIntro} />}
      <div className="titlebar"><Logo size={16} /><span>Zen Strike</span></div>
      <nav aria-label="Main">
        {rest.map(item)}
        <span className="fill" />
        {update?.next && <button className="update" disabled={installing} title={update.next.notes || undefined} onClick={install}>{installing ? <LoaderCircle size={17} className="spin" /> : <ArrowDownToLine size={17} />}<span>{installing ? 'Updating' : 'Update'}<small>{installing ? update.progress === null ? 'Zen Strike will reopen' : `Downloading ${update.progress}%` : `Version ${update.next.version}`}</small></span></button>}
        {item(last)}
      </nav>
      <main className={`page-${page}`}>
        {page === 'home' && <Home go={setPage} />}
        {page === 'daily' && <DailyPage go={setPage} />}
        {page === 'radar' && <RadarPage go={setPage} />}
        {page === 'launch' && <Launch />}
        {page === 'todos' && <Todos />}
        {/* Stays mounted, so switching pages never loses the text you are working on. */}
        <Json hidden={page !== 'json'} go={setPage} />
        {page === 'brain' && <Brain />}
        {page === 'settings' && <SettingsPage />}
      </main>
      {toast && <div className={`toast ${toast.bad ? 'bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>{toast.text}<button className="link" onClick={() => setToast(undefined)}>Dismiss</button></div>}
    </Toast.Provider>
  )
}

function Root() {
  const hash = location.hash.slice(1)
  const apply = () => void api.getSettings().then(({ settings }) => { document.documentElement.dataset.theme = settings.theme; document.documentElement.dataset.look = settings.look })
  useEffect(apply, [])
  useEvent('settings', apply)
  return <><Backdrop />{hash === 'popup-daily' ? <DailyPopup /> : hash === 'popup-boot' ? <BootPopup /> : hash === 'popup-quick' ? <QuickPopup /> : hash === 'popup-note' ? <NotePopup /> : hash === 'popup-hint' ? <HintPopup /> : <App start={hash} />}</>
}
// Set before the first paint, so a light theme never flashes dark.
document.documentElement.dataset.theme = first.get('theme') ?? 'dark'
document.documentElement.dataset.look = first.get('look') ?? 'glass'
if (first.get('opening') !== '0' && !location.hash.startsWith('#popup')) document.documentElement.classList.add('intro')
createRoot(document.getElementById('root')!).render(<Root />)
