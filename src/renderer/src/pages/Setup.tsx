import { useState } from 'react'
import { CircleAlert, CircleCheck, Circle } from 'lucide-react'
import type { ToolState } from '../../../shared/types'
import { api, useData } from '../api'
import { Act } from '../ui'

/** What Zen Strike uses on this computer, with one button for each thing that is missing. */
export function Setup({ onlyMissing }: { onlyMissing?: boolean }) {
  const [t, reload] = useData(() => api.tools(), 'tools')
  const [signing, setSigning] = useState(false)
  if (!t) return onlyMissing ? null : <p className="muted">Checking this computer.</p>
  const missing = !t.claude || !t.signedIn || !t.git
  if (onlyMissing && !missing) return null
  const again = async () => { await api.tools(true) }
  const install = (x: keyof ToolState) => <Act kind={x === 'node' ? '' : 'primary'} done="Installed." run={() => api.installTool(x)}>Install</Act>
  const rows = [
    { key: 'claude', name: 'Claude Code', ok: !!t.claude && t.signedIn, info: !t.claude ? 'Writes your daily tasks and suggests pull request fixes.' : t.signedIn ? `Version ${t.claude}, signed in` : signing ? 'Finish signing in in your browser, then press Check again.' : 'Installed. Sign in with your own Claude account to use it.',
      act: !t.claude ? install('claude') : !t.signedIn && <Act kind="primary" run={async () => { await api.signInClaude(); setSigning(true) }}>Sign in</Act> },
    { key: 'git', name: 'Git', ok: !!t.git, info: t.git ? `Version ${t.git}` : 'Reads your commits and applies pull request fixes.', act: !t.git && install('git') },
    { key: 'node', name: 'Node.js', ok: !!t.node, optional: true, info: t.node ? `Version ${t.node}. Zen Strike does not need it, only your own projects might.` : 'Optional. Zen Strike does not need it, only your own projects might.', act: !t.node && install('node') }]
  return <div className="needs"><ul>{rows.filter((r) => !onlyMissing || (!r.ok && !r.optional)).map((r) => <li key={r.key}>{r.ok ? <CircleCheck size={18} className="ok" aria-label="Ready" /> : r.optional ? <Circle size={18} aria-label="Optional" /> : <CircleAlert size={18} className="warn" aria-label="Missing" />}<div><b>{r.name}</b><small>{r.info}</small></div>{r.act}</li>)}</ul>
    <div className="row"><Act kind="quiet" run={async () => { await again(); reload() }}>Check again</Act>{missing && <small>Installs come from Microsoft's winget catalogue. Windows may ask for permission.</small>}</div></div>
}
