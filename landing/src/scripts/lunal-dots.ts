/*
 * LUNAL at the end of every page, in dots that move out of the cursor's way and
 * spring back; a click or tap sends a wave through them. Left alone, they only
 * swell and shrink slowly. With reduced motion the still SVG letters stay.
 */
const MARGIN = 48 // Room around the letters for the dots pushed out of them.
const BUCKETS = 5 // Steps of color, from the dots' own to the lit one.

function start(art: HTMLElement) {
  const canvas = art.querySelector<HTMLCanvasElement>('[data-lunal-canvas]')
  const letters = art.querySelector<SVGSVGElement>('[data-lunal-letters]')
  const shape = letters?.querySelector('path')?.getAttribute('d')
  const ctx = canvas?.getContext('2d')
  if (!canvas || !letters || !shape || !ctx) return

  const path = new Path2D(shape)
  const box = letters.viewBox.baseVal
  let count = 0
  let pitch = 6
  let reach = 80
  let homeX = new Float32Array(0)
  let homeY = homeX
  let x = homeX // Offsets from home, and their speeds.
  let y = homeX
  let vx = homeX
  let vy = homeX
  let heat = homeX
  let share = homeX // How much of a dot's place is inside the letter.
  let colors: string[] = []
  let width = 0
  let height = 0
  let pointer: { x: number; y: number } | null = null
  let waves: { x: number; y: number; r: number }[] = []
  let frame = 0
  let last = 0
  let clock = 0
  let onScreen = false
  let arrived = false

  const paint = () => {
    const style = getComputedStyle(canvas)
    const parts = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    const from = parts(style.color)
    const to = parts(style.outlineColor)
    colors = Array.from({ length: BUCKETS }, (_, i) => {
      const t = i / (BUCKETS - 1)
      return `rgb(${from.map((c, k) => Math.round(c + ((to[k] ?? c) - c) * t)).join(' ')})`
    })
  }

  // One dot for each step of the grid inside a letter. On a letter's edge it's
  // smaller and set inwards, which keeps the slanted strokes smooth.
  const lay = () => {
    const size = letters.getBoundingClientRect()
    if (!size.width || (size.width === width && size.height === height)) return
    width = size.width
    height = size.height
    const scale = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round((width + MARGIN * 2) * scale)
    canvas.height = Math.round((height + MARGIN * 2) * scale)
    pitch = Math.max(3.4, width / 145)
    reach = Math.min(92, Math.max(44, width * 0.1))
    const unit = box.width / width
    const xs: number[] = []
    const ys: number[] = []
    const shares: number[] = []
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    for (let py = pitch / 2; py < height + pitch / 2; py += pitch)
      for (let px = pitch / 2; px < width + pitch / 2; px += pitch) {
        let inside = 0
        let sumX = 0
        let sumY = 0
        for (let sy = -1.5; sy <= 1.5; sy++)
          for (let sx = -1.5; sx <= 1.5; sx++)
            if (ctx.isPointInPath(path, box.x + (px + (sx * pitch) / 4) * unit, box.y + (py + (sy * pitch) / 4) * unit)) {
              inside++
              sumX += (sx * pitch) / 4
              sumY += (sy * pitch) / 4
            }
        if (inside < 3) continue
        xs.push(px + sumX / inside + MARGIN)
        ys.push(py + sumY / inside + MARGIN)
        shares.push(Math.sqrt(inside / 16))
      }
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    count = xs.length
    homeX = Float32Array.from(xs)
    homeY = Float32Array.from(ys)
    share = Float32Array.from(shares)
    ;[x, y, vx, vy, heat] = Array.from({ length: 5 }, () => new Float32Array(count)) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array]
    if (!arrived) scatter()
    draw()
  }

  // Before they're first seen, the dots wait below their places.
  const scatter = () => {
    for (let i = 0; i < count; i++) {
      x[i] = (Math.random() - 0.5) * 60
      y[i] = 30 + Math.random() * 90
    }
  }

  const step = (dt: number) => {
    const ease = Math.pow(0.84, dt)
    for (const wave of waves) wave.r += 11 * dt
    waves = waves.filter((wave) => wave.r < width * 1.2)
    let busy = waves.length > 0
    for (let i = 0; i < count; i++) {
      const px = homeX[i]! + x[i]!
      const py = homeY[i]! + y[i]!
      let warm = 0
      if (pointer) {
        const dx = px - pointer.x
        const dy = py - pointer.y
        const d = Math.hypot(dx, dy)
        if (d < reach) {
          const push = (1 - d / reach) ** 2 * 5.2 * dt
          vx[i]! += (dx / (d || 1)) * push
          vy[i]! += (dy / (d || 1)) * push
          warm = 1 - d / reach
        }
      }
      for (const wave of waves) {
        const dx = homeX[i]! - wave.x
        const dy = homeY[i]! - wave.y
        const d = Math.hypot(dx, dy)
        const near = 1 - Math.abs(d - wave.r) / 34
        if (near > 0) {
          const push = near * 2.6 * dt * (1 - wave.r / (width * 1.2))
          vx[i]! += (dx / (d || 1)) * push
          vy[i]! += (dy / (d || 1)) * push
          warm = Math.max(warm, near)
        }
      }
      vx[i] = (vx[i]! - x[i]! * 0.055 * dt) * ease
      vy[i] = (vy[i]! - y[i]! * 0.055 * dt) * ease
      x[i]! += vx[i]! * dt
      y[i]! += vy[i]! * dt
      heat[i] = Math.max(warm, heat[i]! * Math.pow(0.93, dt))
      if (!busy && (Math.abs(x[i]!) + Math.abs(y[i]!) > 0.05 || heat[i]! > 0.05)) busy = true
    }
    return busy
  }

  const draw = () => {
    ctx.clearRect(0, 0, width + MARGIN * 2, height + MARGIN * 2)
    const groups: number[][] = colors.map(() => [])
    for (let i = 0; i < count; i++) groups[Math.min(BUCKETS - 1, Math.round(heat[i]! * (BUCKETS - 1)))]!.push(i)
    groups.forEach((group, bucket) => {
      ctx.fillStyle = colors[bucket]!
      for (const i of group) {
        const hx = homeX[i]!
        const hy = homeY[i]!
        // Two slow swells crossing the word.
        const swell = Math.sin(hx * 0.011 + hy * 0.018 - clock * 0.0011) + Math.sin(hx * -0.017 + hy * 0.009 + clock * 0.0008)
        const side = pitch * share[i]! * (0.7 + swell * 0.085 + heat[i]! * 0.1)
        ctx.fillRect(hx + x[i]! - side / 2, hy + y[i]! - side / 2, side, side)
      }
    })
  }

  let moving = true
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick)
    const gap = now - last
    // At rest only the swell is left, and that needs few frames.
    if (!moving && !pointer && gap < 40) return
    last = now
    const spent = Math.min(gap, 50)
    clock += spent
    moving = step(spent / 16.7)
    draw()
  }
  const run = () => {
    const wanted = onScreen && !document.hidden
    if (wanted && !frame) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    } else if (!wanted && frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  const at = (event: PointerEvent) => {
    const from = canvas.getBoundingClientRect()
    return { x: event.clientX - from.left, y: event.clientY - from.top }
  }
  art.addEventListener('pointermove', (event) => {
    pointer = at(event)
  })
  const leave = () => {
    pointer = null
    moving = true
  }
  art.addEventListener('pointerleave', leave)
  art.addEventListener('pointercancel', leave)
  art.addEventListener('pointerup', (event) => event.pointerType !== 'mouse' && leave())
  art.addEventListener('pointerdown', (event) => {
    waves = [...waves.slice(-2), { ...at(event), r: 0 }]
    moving = true
  })
  window.addEventListener('themechange', () => {
    paint()
    draw()
  })

  paint()
  lay()
  art.dataset.live = ''
  new ResizeObserver(lay).observe(letters)
  new IntersectionObserver(
    ([entry]) => {
      onScreen = !!entry?.isIntersecting
      if (onScreen) arrived = moving = true
      run()
    },
    { threshold: 0.12 },
  ).observe(canvas)
  document.addEventListener('visibilitychange', run)
}

if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelectorAll<HTMLElement>('[data-lunal]').forEach(start)
