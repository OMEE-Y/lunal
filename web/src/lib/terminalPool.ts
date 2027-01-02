import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { screenOf, unfinishedAt, type SavedTerminal, type TerminalPlace } from '@lunal/shared'
import { getAuthToken } from '@/lib/authToken'
import { isLocalUrl } from '@/lib/localAddress'
import { LocalEcho } from '@/lib/localEcho'
import { isSigningOut } from '@/lib/signOut'
import { redrawWithFont } from '@/lib/terminalFont'
import { shortcutFor } from '@/lib/terminalKeys'
import { TerminalLink, type LinkState } from '@/lib/terminalLink'
import { sessions, setTerminalTitle, terminalUrl } from '@/lib/terminalTabs'

/*
 * The terminals, kept apart from the page: each has its own xterm.js and
 * connection, which stay as they are while another tab, tool or task is
 * showing. The panel only puts one on screen (`show`). So going back to one is
 * instant: same screen, same scroll, same selection, its output drawn meanwhile.
 *
 * The ones not shown for longest are let go past MAX_VIEWS, and all of them
 * with the page. What they showed is kept (for a refresh, in sessionStorage),
 * and drawn at once when they're back, before they're connected.
 */

export const THEMES: Record<'light' | 'dark', ITheme> = {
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

/** Terminals kept as they are, at most. */
const MAX_VIEWS = 12
/** …and of those, drawn on the GPU: a browser lets a page have only so many at once. */
const MAX_DRAWN = 4
const SCROLLBACK = 5000
/** What's kept of one for a refresh. */
const SAVED_SCROLLBACK = 1000
const MAX_SAVED_LENGTH = 400_000
const SAVED_KEY = 'terminal-screens'
const SIZE_KEY = 'terminal-size'

/**
 * Someone clicked or typed on the page this recently: a reconnect may bring
 * back a sandbox that sleeps. Without it, a terminal left open would wake the
 * sandbox again every time it's put to sleep.
 */
const ACTIVE_MS = 2 * 60_000
let lastActivity = Date.now()

interface Size {
  cols: number
  rows: number
}

export interface ViewState {
  link: LinkState
  /** It has shown something: what's there stays while it reconnects. */
  drawn: boolean
}

/** A terminal's screen from before. */
interface Saved extends Size {
  screen: string
  /** What of the shell's output is on it, when that's known. */
  place: TerminalPlace | null
}

/** Of xterm.js's own, what its API leaves out. */
interface Internals {
  _core: { writeSync(data: string): void; coreService: { onUserInput(listener: () => void): unknown } }
}

const views = new Map<string, TerminalView>()
let theme: 'light' | 'dark' = 'dark'

// ---- Sizes and screens from before ----

const readStored = <T>(storage: Storage, key: string): T | null => {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}

const isSize = (size: Size | null): size is Size => !!size && size.cols >= 10 && size.cols <= 500 && size.rows >= 5 && size.rows <= 200

/** The size terminals were last shown at: one that isn't on screen yet starts its shell at that. */
let lastSize: Size = ((size) => (isSize(size) ? size : { cols: 80, rows: 24 }))(readStored<Size>(localStorage, SIZE_KEY))

const rememberSize = ({ cols, rows }: Size) => {
  if (lastSize.cols === cols && lastSize.rows === rows) return
  lastSize = { cols, rows }
  try {
    localStorage.setItem(SIZE_KEY, JSON.stringify(lastSize))
  } catch {
    // Not kept, then.
  }
}

const saved = new Map<string, Saved>(Object.entries(readStored<Record<string, Saved>>(sessionStorage, SAVED_KEY) ?? {}))
try {
  // A tab opened from this one gets a copy of its storage: only the page that saved them has them.
  sessionStorage.removeItem(SAVED_KEY)
} catch {
  // Nothing kept.
}

window.addEventListener('pagehide', () => {
  if (isSigningOut()) return
  for (const view of views.values()) view.save()
  // The latest first, as many as fit.
  const kept: Record<string, Saved> = {}
  for (const [sid, screen] of [...saved].reverse()) {
    try {
      sessionStorage.setItem(SAVED_KEY, JSON.stringify({ ...kept, [sid]: screen }))
      kept[sid] = screen
    } catch {
      break
    }
  }
})

// ---- Someone's here ----

for (const type of ['pointerdown', 'keydown'] as const) {
  window.addEventListener(
    type,
    () => {
      const wasAway = Date.now() - lastActivity > ACTIVE_MS
      lastActivity = Date.now()
      for (const view of views.values()) if (wasAway || view.sleeping) view.link.check()
    },
    { capture: true, passive: true },
  )
}
const checkAll = () => {
  for (const view of views.values()) view.link.check()
}
window.addEventListener('online', checkAll)
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkAll())

// ---- Connections ready ahead ----

/** A connection to core that's open and signed in, for the next terminal: it opens as quickly as one that's there. */
let spare: { taskId: string; socket: WebSocket; openedAt: number } | null = null
/** One that didn't last: no more for a while (a core that doesn't know them yet). */
let noSparesUntil = 0
const SPARE_SHORT_MS = 15_000
const SPARE_PAUSE_MS = 5 * 60_000

const prepareSpare = (taskId: string) => {
  if (spare?.taskId === taskId || Date.now() < noSparesUntil) return
  dropSpare()
  const socket = new WebSocket(terminalUrl(taskId))
  const mine = (spare = { taskId, socket, openedAt: Date.now() })
  socket.onopen = async () => {
    const token = await getAuthToken()
    if (token && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'hello', token }))
  }
  socket.onclose = () => {
    if (spare !== mine) return
    spare = null
    if (Date.now() - mine.openedAt < SPARE_SHORT_MS) noSparesUntil = Date.now() + SPARE_PAUSE_MS
  }
}

const dropSpare = () => {
  const socket = spare?.socket
  spare = null
  socket?.close()
}

const dial = (taskId: string) => {
  if (spare?.taskId === taskId && spare.socket.readyState === WebSocket.OPEN) {
    const { socket } = spare
    spare = null
    socket.onopen = socket.onclose = null
    setTimeout(() => prepareSpare(taskId), 1000)
    return socket
  }
  return new WebSocket(terminalUrl(taskId))
}

// ---- Terminals ----

/** Where the ones not on screen are: in the page, so they keep their size, but nowhere to be seen. */
let parking: HTMLElement | null = null
const park = () => {
  if (!parking) {
    parking = document.createElement('div')
    parking.setAttribute('aria-hidden', 'true')
    parking.inert = true
    Object.assign(parking.style, { position: 'fixed', left: '-10000px', top: '0', width: '800px', height: '600px', visibility: 'hidden' })
    document.body.append(parking)
  }
  return parking
}

export class TerminalView {
  readonly taskId: string
  readonly sid: string
  readonly link: TerminalLink
  /** It has a tab on the page: not let go of. */
  private held = false
  /** Opens a link to the sandbox's own server in the app, when the page can. */
  private openLocal: ((url: string) => void) | null = null
  private readonly term: Terminal
  private readonly fit = new FitAddon()
  private readonly echo: LocalEcho
  private readonly host = document.createElement('div')
  private readonly listeners = new Set<() => void>()
  private state: ViewState = { link: 'connecting', drawn: false }
  private title = ''
  /** Draws on the GPU while there is one. */
  private webgl: { dispose(): void } | null = null
  private observer: ResizeObserver | null = null
  private resizeTimer: ReturnType<typeof setTimeout> | undefined
  /** Output being drawn whose questions come too late to answer. */
  private late = 0
  private typed = false
  private disposed = false

  constructor(taskId: string, sid: string) {
    this.taskId = taskId
    this.sid = sid
    const before = saved.get(sid)
    saved.delete(sid)
    const size = before && isSize(before) ? before : lastSize
    const term = (this.term = new Terminal({
      cols: size.cols,
      rows: size.rows,
      cursorBlink: true,
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: SCROLLBACK,
      theme: THEMES[theme],
      allowProposedApi: false,
    }))
    this.echo = new LocalEcho(term)
    this.host.className = 'absolute inset-0 py-2 pl-3'
    park().append(this.host)
    term.loadAddon(this.fit)
    // Links are clickable. A local one (a dev server's http://localhost:4321) is a server in the
    // sandbox, so it opens in the in-app browser; anything else opens in a new tab.
    term.loadAddon(
      new WebLinksAddon((event, uri) => {
        event.preventDefault()
        if (this.openLocal && isLocalUrl(uri)) this.openLocal(uri)
        else window.open(uri, '_blank', 'noopener,noreferrer')
      }),
    )
    term.open(this.host)
    term.attachCustomKeyEventHandler((event) => {
      const data = shortcutFor(event)
      if (data === null) return true
      event.preventDefault() // Cmd+← is also the browser's Back
      term.input(data) // through onData, like any other keystroke
      return false
    })
    term.onTitleChange((title) => {
      this.title = title.trim()
      setTerminalTitle(sid, this.title)
    })
    ;(term as unknown as Internals)._core.coreService.onUserInput(() => (this.typed = true))
    term.onData((data) => {
      // An answer to an app that asked while nobody was connected: it would be typed in whatever runs now.
      const { typed } = this
      this.typed = false
      if (this.late && !typed) return
      if (typed) this.echo.input(data)
      this.link.input(data)
    })

    if (before) {
      term.write(before.screen)
      this.state = { link: 'connecting', drawn: true }
    }
    this.link = new TerminalLink({
      terminal: sid,
      have: before?.place,
      dial: () => dial(taskId),
      token: getAuthToken,
      // One that isn't on screen never wakes a sandbox.
      wake: () => this.shown && Date.now() - lastActivity < ACTIVE_MS,
      shown: () => this.shown,
      onState: (link) => {
        this.echo.enabled = link === 'ready'
        this.set({ link })
      },
      screen: {
        size: () => ({ cols: term.cols, rows: term.rows }),
        write: (bytes, drawn, late) => {
          if (late) this.late++
          this.echo.output(bytes, () => {
            if (late) this.late--
            drawn()
          })
          if (bytes.length) this.set({ drawn: true })
        },
        replace: (bytes, drawn, size) => this.replace(bytes, drawn, size),
      },
    })
    this.link.connect()
  }

  get sleeping() {
    return this.state.link === 'asleep'
  }

  get kept() {
    return this.held
  }

  get shown() {
    return !!this.observer
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  readonly snapshot = () => this.state

  /** It has a tab on the page, until the returned function is called. */
  hold() {
    this.held = true
    return () => void (this.held = false)
  }

  openLocalWith(open: ((url: string) => void) | null) {
    this.openLocal = open
  }

  /** Puts it on screen, in `container`, at its size. */
  show(container: HTMLElement) {
    if (this.disposed) return
    // The latest shown last: the first ones are let go first.
    views.delete(this.sid)
    views.set(this.sid, this)
    container.append(this.host)
    this.observer?.disconnect()
    // Keeps the shell's size in step with the panel's.
    this.observer = new ResizeObserver(() => {
      clearTimeout(this.resizeTimer)
      this.resizeTimer = setTimeout(() => this.refit(), 80)
    })
    this.observer.observe(container)
    this.refit()
    this.draw()
    this.term.refresh(0, this.term.rows - 1)
    prepareSpare(this.taskId)
    // It may have been left asleep, be waiting to try again, or be another window's.
    if (this.state.link === 'elsewhere') this.link.takeBack()
    else if (this.state.link !== 'ready') this.link.check()
  }

  /** Takes it off screen. It goes on as it is. */
  hide() {
    clearTimeout(this.resizeTimer)
    this.observer?.disconnect()
    this.observer = null
    if (!this.disposed) park().append(this.host)
  }

  focus() {
    this.term.focus()
  }

  paint() {
    this.term.options.theme = THEMES[theme]
  }

  /** Keeps what it shows for when it's opened again. */
  save() {
    if (!this.state.drawn) return
    const { term, echo } = this
    try {
      // A guess comes off the screen first, and output on its way is drawn.
      echo.reset()
      for (let i = 0; i < 5 && !echo.still; i++) (term as unknown as Internals)._core.writeSync('')
      const { cols, rows } = term
      const screen = screenOf(term as unknown as SavedTerminal, {
        scrollback: SAVED_SCROLLBACK,
        maxLength: MAX_SAVED_LENGTH,
        title: this.title,
      })
      saved.delete(this.sid)
      saved.set(this.sid, { screen, cols, rows, place: echo.still ? this.link.at : null })
    } catch (error) {
      console.warn('[terminal] not kept', error)
    }
  }

  /** Lets go of it. With `end`, its shell too: false when that couldn't be said. */
  dispose({ end = false } = {}): boolean {
    if (this.disposed) return false
    this.hide()
    this.disposed = true
    views.delete(this.sid)
    if (sessions.get(this.sid) === this) sessions.delete(this.sid)
    const ended = this.link.close({ end })
    if (end) saved.delete(this.sid)
    this.echo.dispose()
    this.webgl?.dispose()
    this.webgl = null
    this.term.dispose()
    this.host.remove()
    return ended
  }

  end(): boolean {
    return this.dispose({ end: true })
  }

  private set(next: Partial<ViewState>) {
    const state = { ...this.state, ...next }
    if (state.link === this.state.link && state.drawn === this.state.drawn) return
    this.state = state
    for (const listener of this.listeners) listener()
  }

  /** A whole screen in place of this one, drawn in one go, and scrolled back to where it was. */
  private replace(bytes: Uint8Array, drawn: () => void, size?: Size) {
    const { term } = this
    const { baseY, viewportY } = term.buffer.active
    const up = baseY - viewportY
    // It's drawn as it was saved, then fitted to the panel again.
    if (size && isSize(size) && (size.cols !== term.cols || size.rows !== term.rows)) term.resize(size.cols, size.rows)
    const end = unfinishedAt(bytes)
    const text = new TextDecoder().decode(bytes.subarray(0, end))
    this.echo.replace(text && `\x1b[?2026h${text}\x1b[?2026l`, () => {
      if (up > 0) term.scrollToLine(Math.max(0, term.buffer.active.baseY - up))
      if (this.shown) this.refit()
      drawn()
    })
    if (end < bytes.length) this.echo.output(bytes.subarray(end))
    if (bytes.length) this.set({ drawn: true })
  }

  /** Fits it to where it's shown. */
  private refit() {
    if (!this.host.offsetParent) return // hidden
    const to = this.fit.proposeDimensions()
    if (!to || !isSize(to)) return
    rememberSize(to)
    const { term } = this
    if (to.cols === term.cols && to.rows === term.rows) return
    // Predictions off screen first: a reflow would leave them in the wrong cells.
    this.echo.reset(() => {
      if (this.disposed) return
      term.resize(to.cols, to.rows)
      this.link.resize()
    })
  }

  /** Draws it on the GPU, as VS Code does: heavy output and full-screen apps stay smooth. */
  private draw() {
    if (this.webgl) return
    // Without WebGL, or if the GPU drops it, xterm's own renderer takes over.
    try {
      const addon = new WebglAddon()
      let stopRedraw = () => {}
      const webgl = {
        dispose: () => {
          stopRedraw()
          addon.dispose()
          if (this.webgl === webgl) this.webgl = null
        },
      }
      addon.onContextLoss(() => webgl.dispose())
      this.term.loadAddon(addon)
      // The web font may arrive after the terminal opened: its letters are drawn again once it's in.
      stopRedraw = redrawWithFont(addon, () => document.fonts.load('13px "JetBrains Mono"'))
      this.webgl = webgl
    } catch {
      return // No WebGL2 here.
    }
    // The ones shown longest ago give theirs back.
    const drawn = [...views.values()].filter((view) => view.webgl && !view.shown)
    for (const view of drawn.slice(0, Math.max(0, drawn.length + 1 - MAX_DRAWN))) view.webgl?.dispose()
  }
}

/** A task's terminal, as it was left: connecting if it's new here. */
export const terminalView = (taskId: string, sid: string) => {
  let view = views.get(sid)
  if (view) return view
  for (const old of [...views.values()]) {
    if (views.size < MAX_VIEWS) break
    if (old.kept) continue
    old.save()
    old.dispose()
  }
  view = new TerminalView(taskId, sid)
  views.set(sid, view)
  sessions.set(sid, view)
  return view
}

/** Gets a task's terminals connected before they're looked at. None of them wakes its sandbox. */
export const warmTerminals = (taskId: string, sids: string[]) => {
  for (const sid of sids) terminalView(taskId, sid)
}

/** Dials a task's terminals again and draws them afresh. Their shells go on. */
export const restartTerminals = (taskId: string) => {
  for (const view of views.values()) if (view.taskId === taskId) view.link.restart()
}

/** Light or dark, all of them. */
export const paintTerminals = (next: 'light' | 'dark') => {
  if (theme === next) return
  theme = next
  for (const view of views.values()) view.paint()
}
