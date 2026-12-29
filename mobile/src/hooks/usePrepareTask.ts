import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'

/** What a new task would start with, as useCreateTask sends it. */
export interface TaskPicks {
  environmentId: string
  branch?: string
  size?: string
  os?: string
  sandboxCredentialId?: string
  agentCredentialId?: string
}

/** Asked this long after a key press, and again this often while the typing goes on. */
const WAIT_MS = 400
const EVERY_MS = 60_000

/**
 * While a new task is typed, asks the server to get its sandbox ready, so it's
 * there (or nearly) once the message is sent. The server lets it go a few
 * minutes after the last time it's asked. `picks` null: nothing to get ready.
 * Text that was there already (a draft) doesn't count until it's changed.
 */
export const usePrepareTask = (text: string, picks: TaskPicks | null) => {
  const before = useRef<string | null>(text)
  const asked = useRef({ key: '', at: 0 })
  const key = picks ? JSON.stringify(picks) : ''
  useEffect(() => {
    if (text === before.current) return
    before.current = null
    // Sent, or cleared: what's typed next is another task.
    if (!text.trim()) asked.current.key = ''
    if (!key || !text.trim()) return
    if (asked.current.key === key && Date.now() - asked.current.at < EVERY_MS) return
    const timer = setTimeout(() => {
      asked.current = { key, at: Date.now() }
      // Only makes things quicker: the task starts just the same without.
      void api.post('/tasks/prepare', JSON.parse(key)).catch(() => {})
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [text, key])
}
