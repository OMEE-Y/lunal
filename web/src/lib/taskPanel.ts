import type { SidebarTab, TaskLayout, TaskView } from '@/lib/taskLayout'

/*
 * The task's right panel: everything but the chat, one tool at a time. It's
 * saved as the layout's `view` (the editor, browser or desktop; `chat` for
 * none of them) and `sidebar` (the lists and terminals, and whether it's open).
 */

export type PanelTool = SidebarTab | Exclude<TaskView, 'chat'>

export interface TaskPanel {
  open: boolean
  tool: PanelTool
  /** The list (or terminal) shown last: what's there once a browser's last page closes. */
  side: SidebarTab
}

type Saved = Pick<TaskLayout, 'view' | 'sidebar'>

export const isSideTab = (tool: PanelTool): tool is SidebarTab =>
  tool === 'files' || tool === 'search' || tool === 'changes' || tool === 'terminal'

/** The tools that list files: in a wide panel, the editor shows beside them. */
export const listsFiles = (tool: PanelTool) => tool === 'files' || tool === 'search' || tool === 'changes'

/** The panel as it was left. On a small screen it starts shut: there it would cover the chat. */
export const openedPanel = ({ view, sidebar }: Saved, wide: boolean): TaskPanel => ({
  // A view is only saved while it's on screen (and, before the panel had them, it was the whole page).
  open: wide && (sidebar.open || view !== 'chat'),
  tool: view === 'chat' ? sidebar.tab : view,
  side: sidebar.tab,
})

/** What to save of it. Shut on a small screen isn't a choice for wide ones: `last` is kept. */
export const savedPanel = (panel: TaskPanel, wide: boolean, last: Saved | null): Saved => ({
  view: panel.open ? (isSideTab(panel.tool) ? 'chat' : panel.tool) : wide ? 'chat' : (last?.view ?? 'chat'),
  sidebar: { open: wide ? panel.open : (last?.sidebar.open ?? false), tab: panel.side },
})
