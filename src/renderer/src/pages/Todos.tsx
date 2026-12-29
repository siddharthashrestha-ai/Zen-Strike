import { useState } from 'react'
import { Flag, Plus, Trash2 } from 'lucide-react'
import type { Todo } from '../../../shared/types'
import { dayKey } from '../../../shared/schedule'
import { api, useData } from '../api'
import { Empty, Head } from '../ui'

export function Todos() {
  const [todos, reload] = useData(api.todos, 'todos')
  const [text, setText] = useState('')
  const [showDone, setShowDone] = useState(false)
  if (!todos) return null
  const save = (t: Todo[]) => void api.saveTodos(t).then(reload)
  const patch = (id: string, p: Partial<Todo>) => save(todos.map((t) => (t.id === id ? { ...t, ...p } : t)))
  const today = dayKey(new Date())
  const rank = (t: Todo) => (t.due && t.due <= today ? 0 : t.priority === 'high' ? 1 : 2)
  const open = todos.filter((t) => !t.done).sort((a, b) => rank(a) - rank(b) || (a.due ?? '9').localeCompare(b.due ?? '9'))
  const done = todos.filter((t) => t.done).sort((a, b) => (b.completed ?? '').localeCompare(a.completed ?? ''))
  const row = (t: Todo) => (
    <li key={t.id} className={t.done ? 'done' : ''}>
      <input type="checkbox" checked={t.done} aria-label={`Done: ${t.text}`} onChange={(e) => patch(t.id, { done: e.target.checked, completed: e.target.checked ? new Date().toISOString() : undefined })} />
      <input className="plain" defaultValue={t.text} aria-label="To-do text" onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = t.text; else if (v !== t.text) patch(t.id, { text: v }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {!t.done && <input type="date" value={t.due ?? ''} aria-label="Due date" className={t.due && t.due < today ? 'late' : t.due ? '' : 'unset'} onChange={(e) => patch(t.id, { due: e.target.value || undefined })} />}
      {!t.done && <button className={`icon ${t.priority === 'high' ? 'on' : ''}`} aria-pressed={t.priority === 'high'} title="Important" aria-label="Important" onClick={() => patch(t.id, { priority: t.priority === 'high' ? 'normal' : 'high' })}><Flag size={16} /></button>}
      <button className="icon" title="Delete" aria-label={`Delete ${t.text}`} onClick={() => save(todos.filter((x) => x.id !== t.id))}><Trash2 size={16} /></button>
    </li>)
  return (
    <div className="narrow">
      <Head title="To-dos" />
      <form className="add" onSubmit={(e) => { e.preventDefault(); void api.addTodo(text).then(() => { setText(''); reload() }) }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What needs doing?" aria-label="New to-do" autoFocus /><button className="btn primary" disabled={!text.trim()}><Plus size={16} />Add</button>
      </form>
      {open.length ? <ul className="todos">{open.map(row)}</ul> : <Empty title="All clear">Add something above, or use the quick to-do shortcut from any app.</Empty>}
      {done.length > 0 && <>
        <div className="row"><button className="link" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} {done.length} completed</button>
          {showDone && <button className="link" onClick={() => save(todos.filter((t) => !t.done))}>Clear completed</button>}</div>
        {showDone && <ul className="todos">{done.slice(0, 200).map(row)}</ul>}</>}
    </div>
  )
}
