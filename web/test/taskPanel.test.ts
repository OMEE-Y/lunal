import { describe, expect, test } from 'vitest'
import { openedPanel, savedPanel } from '../src/lib/taskPanel'

const files = { open: false, tab: 'files' as const }

describe('the task panel', () => {
  test('opens on the view that was left open, also from before the panel held it', () => {
    expect(openedPanel({ view: 'browser', sidebar: files }, true)).toEqual({ open: true, tool: 'browser', side: 'files' })
    expect(openedPanel({ view: 'chat', sidebar: { open: true, tab: 'terminal' } }, true)).toEqual({
      open: true,
      tool: 'terminal',
      side: 'terminal',
    })
    expect(openedPanel({ view: 'chat', sidebar: files }, true).open).toBe(false)
  })

  test('starts shut on a small screen, without forgetting it was open', () => {
    const saved = { view: 'desktop' as const, sidebar: { open: true, tab: 'changes' as const } }
    const panel = openedPanel(saved, false)
    expect(panel.open).toBe(false)
    expect(savedPanel(panel, false, saved)).toEqual(saved)
  })

  test('comes back as it was saved', () => {
    for (const tool of ['files', 'terminal', 'editor', 'browser', 'desktop'] as const) {
      const side = tool === 'terminal' ? tool : ('files' as const)
      const panel = { open: true, tool, side }
      expect(openedPanel(savedPanel(panel, true, null), true)).toEqual(panel)
    }
  })

  test('shut, it stays shut', () => {
    expect(openedPanel(savedPanel({ open: false, tool: 'browser', side: 'files' }, true, null), true).open).toBe(false)
  })
})
