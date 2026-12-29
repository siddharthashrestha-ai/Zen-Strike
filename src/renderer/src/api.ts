import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api } from '../../main/api'

type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> }
interface Bridge { call(name: string, args: unknown[]): Promise<{ ok?: unknown; error?: string }>; on(event: string, fn: (...a: any[]) => void): () => void }
const bridge = (window as unknown as { zen: Bridge }).zen

export const api = new Proxy({} as Client, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    const r = await bridge.call(name, args)
    if (r.error !== undefined) throw new Error(r.error)
    return r.ok
  }
})

export function useEvent(event: string, fn: (...a: any[]) => void) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => bridge.on(event, (...a) => ref.current(...a)), [event])
}

/** Loads a value now and again whenever one of the events arrives. */
export function useData<T>(get: () => Promise<T>, event?: string): [T | undefined, () => void, string] {
  const [v, set] = useState<T>()
  const [err, setErr] = useState('')
  const ref = useRef(get)
  ref.current = get
  const reload = useCallback(() => { ref.current().then((x) => { set(x); setErr('') }, (e) => setErr(e.message)) }, [])
  useEffect(reload, [reload])
  useEvent(event ?? 'goto', () => { if (event) reload() })
  return [v, reload, err]
}
