import { contextBridge, ipcRenderer } from 'electron'

const EVENTS = ['daily', 'procs', 'log', 'goto', 'handoff', 'settings', 'todos', 'radar', 'fix', 'update', 'notes', 'tools', 'hint']
contextBridge.exposeInMainWorld('zen', {
  call: async (name: string, args: unknown[]) => ipcRenderer.invoke('zen', name, args),
  on: (event: string, fn: (...a: unknown[]) => void) => {
    if (!EVENTS.includes(event)) return () => {}
    const l = (_e: unknown, ...a: unknown[]) => fn(...a)
    ipcRenderer.on(event, l)
    return () => { ipcRenderer.removeListener(event, l) }
  }
})
