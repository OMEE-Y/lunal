import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useTheme } from 'next-themes'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { FLOW_ACK_BYTES } from '@lunal/shared'
import { useOpenInBrowser } from '@/components/tasks/openInBrowser'
import Button from '@/components/ui/Button'
import Spinner from '@/components/ui/Spinner'
import api from '@/lib/api'
import { getAuthToken } from '@/lib/authToken'
import { isLocalUrl } from '@/lib/localAddress'
import { LocalEcho } from '@/lib/localEcho'
import type { SavedTerminals } from '@/lib/taskLayout'
import { redrawWithFont } from '@/lib/terminalFont'
import { shortcutFor } from '@/lib/terminalKeys'
import { killed, setTerminalTitle, terminalUrl } from '@/lib/terminalTabs'

/** `elsewhere`: another window took the shell; one shows it at a time. */
type Status = { state: 'connecting' } | { state: 'ready' } | { state: 'elsewhere' }

/** The longest wait between tries to reconnect (the shell keeps running on the server). */
const MAX_RETRY_WAIT_MS = 10_000
/** How long taking the shell straight from the daemon may take before it stays on core's path. */
const SWITCH_TIMEOUT_MS = 8_000

/**
 * Someone clicked or typed on the page this recently: a reconnect may bring
 * back a sandbox Lunal saved and removed while idle. Without it, a terminal
 * left open would wake the sandbox again every time it's put to sleep.
 */
const ACTIVE_MS = 2 * 60_000
let lastActivity = Date.now()
/** Sessions waiting to reconnect, tried again the moment someone's back. */
const onActivity = new Set<() => void>()
if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(
      type,
      () => {
        const wasAway = Date.now() - lastActivity > ACTIVE_MS
        lastActivity = Date.now()
        if (wasAway) for (const retry of [...onActivity]) retry()
      },
      { capture: true, passive: true },
    )
  }
}

const THEMES: Record<'light' | 'dark', ITheme> = {
  dark: {
    background: '#111113',
    foreground: '#e4e4e7',
    cursor: '#ededed',
    cursorAccent: '#111113',
    selectionBackground: '#3a3a40',
  },
  light: {
    background: '#ffffff',
    foreground: '#171717',
    cursor: '#171717',
    cursorAccent: '#ffffff',
    selectionBackground: '#e6e6e8',
    // Default ANSI white/bright-white vanish on a white background.
    white: '#71717a',
    brightWhite: '#52525b',
    yellow: '#a16207',
    brightYellow: '#ca8a04',
  },
}

/**
 * The task's terminals, one showing at a time. Their tabs are the right
 * panel's (PanelBar). Each is its own shell, reattached to with its recent
 * output if it's still running (lib/terminalTabs).
 */
export default function TerminalPanel({
  taskId,
  visible,
  terminals,
  onAdopt,
  quiet,
}: {
  taskId: string
  visible: boolean
  terminals: SavedTerminals
  /** The shells running in the sandbox: those without a tab get one. */
  onAdopt: (sids: string[]) => void
  /** Opened with the page, not by a click: leaves the keyboard where it is. */
  quiet: boolean
}) {
  const { resolvedTheme } = useTheme()
  const theme = resolvedTheme === 'light' ? 'light' : 'dark'

  /** Until someone clicks in the panel or opens it again, terminals that came with the page don't take the keyboard. */
  const quietRef = useRef(quiet)
  // Before the sessions' own effects, which read it.
  useLayoutEffect(() => {
    if (!visible || !quiet) quietRef.current = false
  }, [visible, quiet])

  const onAdoptRef = useRef(onAdopt)
  useEffect(() => {
    onAdoptRef.current = onAdopt
  })
  useEffect(() => {
    if (!visible) return
    let cancelled = false
    void api
      .get(`/tasks/${taskId}/terminals`)
      .then(({ data }) => {
        if (!cancelled) onAdoptRef.current((data.data as { id: string }[]).map((shell) => shell.id))
      })
      .catch(() => {
        // No sandbox running: nothing to add.
      })
    return () => {
      cancelled = true
    }
  }, [taskId, visible])

  return (
    <div
      className="relative h-full"
      style={{ background: THEMES[theme].background }}
      onPointerDownCapture={() => (quietRef.current = false)}
    >
      {terminals.tabs.map((tab) => {
        const showing = tab.id === terminals.activeId
        return (
          <div key={tab.sid} className={showing ? 'absolute inset-0' : 'hidden'}>
            <TerminalShell taskId={taskId} sid={tab.sid} active={visible && showing} quietRef={quietRef} />
          </div>
        )
      })}
    </div>
  )
}

/** A terminal and its connection: dialed again when it drops or its shell ends. */
function TerminalShell(props: { taskId: string; sid: string; active: boolean; quietRef: RefObject<boolean> }) {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<Status>({ state: 'connecting' })
  return (
    <TerminalSession
      {...props}
      attempt={attempt}
      status={status}
      onStatus={setStatus}
      onTitle={(title) => setTerminalTitle(props.sid, title)}
      // The same shell if it's still running, else a new one.
      onRestart={() => {
        setAttempt((last) => last + 1)
        setStatus({ state: 'connecting' })
      }}
    />
  )
}

/** One shell in the task's sandbox: xterm.js ⇄ WebSocket ⇄ provider PTY. */
function TerminalSession({
  taskId,
  sid,
  attempt,
  active,
  status,
  quietRef,
  onStatus,
  onTitle,
  onRestart,
}: {
  taskId: string
  /** The shell's name on the server: it's reattached to if still running, else a new one starts. */
  sid: string
  /** Bumped to reconnect. */
  attempt: number
  /** On screen: fit and take focus. */
  active: boolean
  status: Status
  /** True while it mustn't take the keyboard. */
  quietRef: RefObject<boolean>
  onStatus: (status: Status) => void
  /** The shell set its title (OSC 0/2). */
  onTitle: (title: string) => void
  onRestart: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const { resolvedTheme } = useTheme()
  const theme = resolvedTheme === 'light' ? 'light' : 'dark'
  // Read from socket callbacks, which outlive any one render.
  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const activeRef = useRef(active)
  activeRef.current = active
  const openInBrowser = useOpenInBrowser()
  const openInBrowserRef = useRef(openInBrowser)
  openInBrowserRef.current = openInBrowser
  const onRestartRef = useRef(onRestart)
  onRestartRef.current = onRestart
  /** Reconnects since the last time the shell was ready. */
  const retries = useRef(0)
  /** The next try, while one is waiting: opening the tab tries at once. */
  const retryRef = useRef<{ timer: ReturnType<typeof setTimeout> } | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: THEMES[theme],
      allowProposedApi: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // Links are clickable. A local one (a dev server's http://localhost:4321) is a server in the
    // sandbox, so it opens in the in-app browser; anything else opens in a new tab.
    term.loadAddon(
      new WebLinksAddon((event, uri) => {
        event.preventDefault()
        const open = openInBrowserRef.current
        if (open && isLocalUrl(uri)) open(uri)
        else window.open(uri, '_blank', 'noopener,noreferrer')
      }),
    )
    term.open(container)
    term.attachCustomKeyEventHandler((event) => {
      const data = shortcutFor(event)
      if (data === null) return true
      event.preventDefault() // Cmd+← is also the browser's Back
      term.input(data) // through onData, like any other keystroke
      return false
    })
    fit.fit()
    termRef.current = term
    fitRef.current = fit
    const echo = new LocalEcho(term)
    const title = term.onTitleChange((value) => onTitleRef.current(value.trim()))

    const socket = new WebSocket(terminalUrl(taskId))
    socket.binaryType = 'arraybuffer'
    let closedByUs = false
    /** Another window opened this shell: dialing back in would take it from there, and back, forever. */
    let taken = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    /** This session's waiting retry, as registered for "someone's back". */
    let retryNow: (() => void) | null = null

    const sendJson = (message: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    }

    /*
     * The shell straight from the sandbox's daemon, where core offers it (DAEMON_TERMINAL_PORT in
     * @lunal/shared): keystrokes and output skip the trip through core. Core's stream is drawn up to its
     * 'switched', then the daemon's; keystrokes typed meanwhile wait, so they reach the shell in order.
     * If it fails or drops, everything goes through core again.
     */
    let direct: WebSocket | null = null
    let mode: 'core' | 'switching' | 'direct' = 'core'
    /** The daemon's output (or its resets) before core said 'switched'. */
    let early: (Uint8Array | 'reset')[] = []
    /** Keystrokes typed while switching. */
    let held: string[] = []
    let switchTimer: ReturnType<typeof setTimeout> | undefined
    /** Core's link to the sandbox is down (it said 'reconnecting'); a straight link may still be up. */
    let coreDown = false

    const sendDirect = (message: object) => {
      if (direct?.readyState === WebSocket.OPEN) direct.send(JSON.stringify(message))
    }
    /** Output drawn and not yet acked, per path: acks go back the way it came. */
    const acker = (sendAck: (message: object) => void) => {
      let drawn = 0
      return {
        drawn: (bytes: number) => {
          drawn += bytes
          if (drawn < FLOW_ACK_BYTES) return
          sendAck({ type: 'ack', bytes: drawn })
          drawn = 0
        },
        reset: () => (drawn = 0),
      }
    }
    const coreAcks = acker(sendJson)
    const directAcks = acker(sendDirect)
    const draw = (bytes: Uint8Array, acks: ReturnType<typeof acker>) => echo.output(bytes, () => acks.drawn(bytes.length))
    /** The output that follows is the shell's whole recent output. */
    const startOver = (acks: ReturnType<typeof acker>) => {
      acks.reset()
      echo.reset()
      term.reset()
    }

    /** Back to core's path: it sends the screen again if it had stopped. */
    const leaveDirect = () => {
      clearTimeout(switchTimer)
      const ws = direct
      direct = null
      ws?.close()
      const was = mode
      mode = 'core'
      early = []
      directAcks.reset()
      if (was === 'core' || socket.readyState !== WebSocket.OPEN) return
      sendJson({ type: 'direct-off' })
      for (const data of held) sendJson({ type: 'input', data })
      held = []
      if (coreDown) {
        echo.enabled = false
        onStatusRef.current({ state: 'connecting' })
      }
    }

    const takeDirect = (url: string, ticket: string) => {
      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch {
        return
      }
      ws.binaryType = 'arraybuffer'
      direct = ws
      mode = 'switching'
      switchTimer = setTimeout(leaveDirect, SWITCH_TIMEOUT_MS)
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', ticket, flow: true }))
      ws.onmessage = (event) => {
        if (direct !== ws) return
        if (event.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(event.data)
          if (mode === 'direct') draw(bytes, directAcks)
          else early.push(bytes)
          return
        }
        try {
          // A flood skipped ahead.
          if ((JSON.parse(event.data as string) as { type: string }).type !== 'reset') return
          if (mode === 'direct') startOver(directAcks)
          else early.push('reset')
        } catch {
          // Ignore anything we don't understand.
        }
      }
      ws.onclose = () => {
        if (direct === ws) leaveDirect()
      }
    }

    /** Core has sent all its output: the daemon's follows straight. */
    const switched = () => {
      if (mode !== 'switching') return
      clearTimeout(switchTimer)
      mode = 'direct'
      for (const item of early) {
        if (item === 'reset') startOver(directAcks)
        else draw(item, directAcks)
      }
      early = []
      // Closing as it switched: they go through core instead, once it's closed.
      if (direct?.readyState !== WebSocket.OPEN) return
      for (const data of held) sendDirect({ type: 'input', data })
      held = []
    }

    socket.onopen = async () => {
      const token = await getAuthToken()
      // flow: output is acked as it's drawn, so a flood can't bury keystrokes (see TerminalPacer).
      // direct: the shell may come straight from the daemon.
      sendJson({
        type: 'auth',
        token: token ?? '',
        terminal: sid,
        cols: term.cols,
        rows: term.rows,
        wake: Date.now() - lastActivity < ACTIVE_MS,
        flow: true,
        direct: true,
      })
    }
    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        if (mode !== 'direct') draw(new Uint8Array(event.data), coreAcks)
        return
      }
      try {
        const message = JSON.parse(event.data as string) as {
          type: string
          message?: string
          code?: number | string | null
          url?: string
          ticket?: string
        }
        if (message.type === 'reset') {
          // The sandbox's link dropped and came back, or a flood skipped ahead: what follows is the shell's
          // whole recent output.
          if (mode !== 'direct') startOver(coreAcks)
        } else if (message.type === 'direct') {
          if (mode === 'core' && !direct && message.url && message.ticket) takeDirect(message.url, message.ticket)
        } else if (message.type === 'switched') {
          switched()
        } else if (message.type === 'reconnecting') {
          coreDown = true
          // Taken straight, the shell may well still be there.
          if (mode === 'direct') return
          echo.enabled = false
          onStatusRef.current({ state: 'connecting' })
        } else if (message.type === 'ready') {
          coreDown = false
          retries.current = 0
          echo.enabled = true
          onStatusRef.current({ state: 'ready' })
          // A tab opened in the background mustn't take the keyboard.
          if (activeRef.current && !quietRef.current) term.focus()
        } else if (message.type === 'exit') {
          // The shell ended (exit typed): a new one, straight away.
          echo.enabled = false
          retries.current = 0
          onStatusRef.current({ state: 'connecting' })
        } else if (message.type === 'error') {
          // Tried again when the socket closes, which follows.
          echo.enabled = false
          taken = message.code === 'taken'
          onStatusRef.current({ state: taken ? 'elsewhere' : 'connecting' })
        }
      } catch {
        // Ignore anything we don't understand.
      }
    }
    socket.onclose = () => {
      clearTimeout(switchTimer)
      direct?.close()
      direct = null
      mode = 'core'
      echo.enabled = false
      echo.reset()
      if (closedByUs || taken) return
      // The shell outlives the connection: dial back in quietly, sooner when the tab is on screen.
      onStatusRef.current({ state: 'connecting' })
      const wait = retries.current === 0 ? 0 : Math.min(500 * 2 ** retries.current, MAX_RETRY_WAIT_MS)
      retries.current++
      const retry = () => {
        clearTimeout(retryTimer)
        onActivity.delete(retry)
        retryNow = null
        retryRef.current = null
        onRestartRef.current()
      }
      retryNow = retry
      retryTimer = setTimeout(retry, wait)
      retryRef.current = { timer: retryTimer }
      onActivity.add(retry)
    }

    const input = term.onData((data) => {
      echo.input(data)
      if (mode === 'switching' || (mode === 'direct' && direct?.readyState !== WebSocket.OPEN)) held.push(data)
      else if (mode === 'direct') sendDirect({ type: 'input', data })
      else sendJson({ type: 'input', data })
    })

    // Keep the PTY's size in step with the panel.
    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (!container.offsetParent) return // hidden
        // Take predictions off screen first: a reflow would leave them in the wrong cells.
        echo.reset(() => {
          fit.fit()
          sendJson({ type: 'resize', cols: term.cols, rows: term.rows })
        })
      }, 80)
    })
    observer.observe(container)

    return () => {
      closedByUs = true
      clearTimeout(retryTimer)
      retryRef.current = null
      if (retryNow) onActivity.delete(retryNow)
      // Closing the socket only detaches the shell; a killed tab says so first.
      if (killed.delete(sid)) sendJson({ type: 'close' })
      clearTimeout(resizeTimer)
      observer.disconnect()
      input.dispose()
      title.dispose()
      echo.dispose()
      clearTimeout(switchTimer)
      const ws = direct
      direct = null
      ws?.close()
      socket.close()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
    // Theme changes are applied below without reconnecting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, sid, attempt])

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = THEMES[theme]
  }, [theme])

  // Drawn on the GPU, as VS Code does: heavy output and full-screen apps stay smooth. Only while it's
  // on screen: a hidden terminal gives back its canvas and letters. Without WebGL, or if the GPU
  // drops it, xterm's own renderer takes over.
  useEffect(() => {
    const term = termRef.current
    if (!active || !term) return
    let stopRedraw = () => {}
    let addon: WebglAddon | null = null
    const drop = () => {
      stopRedraw()
      addon?.dispose()
      addon = null
    }
    try {
      addon = new WebglAddon()
      addon.onContextLoss(drop)
      term.loadAddon(addon)
      // The web font may arrive after the terminal opened: its letters are drawn again once it's in.
      stopRedraw = redrawWithFont(addon, () => document.fonts.load('13px "JetBrains Mono"'))
    } catch {
      // No WebGL2 here.
    }
    return drop
  }, [active, taskId, sid, attempt])

  // Shown again: refit (the size may have changed while hidden) and focus.
  useEffect(() => {
    if (!active) return
    // Waiting to reconnect: try now.
    if (retryRef.current) {
      clearTimeout(retryRef.current.timer)
      retryRef.current = null
      onRestartRef.current()
    }
    const frame = requestAnimationFrame(() => {
      fitRef.current?.fit()
      if (!quietRef.current) termRef.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active, quietRef])

  return (
    <>
      <div ref={containerRef} className="absolute inset-0 py-2 pl-3" />
      {status.state === 'elsewhere' && (
        <div
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/80 px-6 text-center"
          role="status"
        >
          <p className="text-[13px] text-fg-muted">This terminal is open in another window</p>
          <Button size="sm" onClick={onRestart}>
            Use it here
          </Button>
        </div>
      )}
      {status.state === 'connecting' && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          role="status"
          aria-label="Connecting to the sandbox"
        >
          <Spinner className="text-fg-subtle" />
        </div>
      )}
    </>
  )
}
