// What the feature scenes share. Each is drawn in its finished state, so it
// reads without JavaScript or with reduced motion; otherwise it's rewound on
// load and plays once it's seen. After that it's the visitor's to click.
export const moving = !matchMedia('(prefers-reduced-motion: reduce)').matches

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Runs `play` once, when the scene is well into view. */
export function whenSeen(scene: Element, play: () => void) {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      play()
    },
    { threshold: 0.35 },
  )
  observer.observe(scene)
}

/** An element with a class and text (never HTML). */
export function el(tag: string, className = '', text = '') {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
