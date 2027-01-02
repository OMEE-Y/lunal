import type { ReactNode } from 'react'
import { IconAdd, IconBranch, IconCode, IconDesktop, IconFolder, IconGlobe, IconPanelRightClose, IconSearch, IconTerminal } from '@/icons'
import { Favicon, HeaderTab, TabStrip } from '@/components/tasks/WorkTabs'
import { IconButton } from '@/components/ui/Button'
import Menu, { MenuItem } from '@/components/ui/Menu'
import { desktop } from '@/lib/desktop'
import { useShortcutHint } from '@/lib/shortcuts/store'
import type { SavedPage } from '@/lib/taskLayout'
import type { PanelTool } from '@/lib/taskPanel'

/** What the panel can open, in the + menu's order. The desktop app leaves files and pages to the user's own apps. */
const TOOLS: { tool: PanelTool; label: string; icon: ReactNode }[] = [
  { tool: 'files', label: 'Files', icon: <IconFolder /> },
  { tool: 'search', label: 'Search', icon: <IconSearch /> },
  { tool: 'changes', label: desktop ? 'Diff' : 'Changes', icon: <IconBranch /> },
  { tool: 'editor', label: 'Editor', icon: <IconCode /> },
  { tool: 'browser', label: 'Browser', icon: <IconGlobe /> },
  { tool: 'desktop', label: 'Desktop', icon: <IconDesktop /> },
  { tool: 'terminal', label: 'Terminal', icon: <IconTerminal /> },
]
const SHOWN = TOOLS.filter(({ tool }) => !desktop || tool === 'changes' || tool === 'desktop' || tool === 'terminal')

const useHints = (): Record<PanelTool, string | undefined> => ({
  files: useShortcutHint('panel.files'),
  search: useShortcutHint('panel.search'),
  changes: useShortcutHint('panel.changes'),
  editor: useShortcutHint('view.editor'),
  browser: useShortcutHint('view.browser'),
  desktop: useShortcutHint('view.desktop'),
  terminal: useShortcutHint('terminal.toggle'),
})

export interface PanelTabsState {
  tabs: PanelTool[]
  tool: PanelTool | null
  /** The browser's pages, each a tab where the browser's would be. */
  pages: SavedPage[]
  activePage: string | null
  onSelect: (tool: PanelTool) => void
  onSelectPage: (id: string) => void
  onCloseTool: (tool: PanelTool) => void
  onClosePage: (id: string) => void
  /** Picked from the + menu: its tab, or for the browser a new page. */
  onAdd: (tool: PanelTool) => void
}

/** The panel's header: what's open in it as tabs, the + to open more, then at the right `children` and the button that shuts it. */
export function PanelBar({ state, onClose, children }: { state: PanelTabsState; onClose: () => void; children: ReactNode }) {
  const hints = useHints()
  const closeHint = useShortcutHint('panel.toggle')
  const { tabs, tool, pages, activePage } = state
  return (
    <div data-titlebar className="@container flex h-11 shrink-0 items-center gap-1 px-2 pt-1">
      <TabStrip
        label="Panel"
        selected={tool === 'browser' ? activePage : tool}
        add={
          <Menu
            align="start"
            width="w-56"
            className="shrink-0"
            trigger={(props) => (
              <IconButton {...props} label="Open in the panel" size="xs">
                <IconAdd />
              </IconButton>
            )}
          >
            {SHOWN.map((item) => (
              <MenuItem
                key={item.tool}
                icon={item.icon}
                hint={hints[item.tool]}
                letter={hints[item.tool]?.length === 1 ? hints[item.tool] : undefined}
                onSelect={() => state.onAdd(item.tool)}
              >
                {item.label}
              </MenuItem>
            ))}
          </Menu>
        }
      >
        {tabs.map((open) => {
          if (open === 'browser')
            return pages.map((page) => (
              <HeaderTab
                key={page.id}
                active={tool === 'browser' && page.id === activePage}
                label={page.label}
                title={page.label}
                icon={<Favicon src={page.icon} />}
                onSelect={() => state.onSelectPage(page.id)}
                onClose={() => state.onClosePage(page.id)}
              />
            ))
          const item = TOOLS.find((known) => known.tool === open)!
          return (
            <HeaderTab
              key={open}
              active={tool === open}
              label={item.label}
              title={item.label}
              icon={item.icon}
              onSelect={() => state.onSelect(open)}
              onClose={() => state.onCloseTool(open)}
            />
          )
        })}
      </TabStrip>
      <span className="flex-1" />
      {children}
      {/* Where the task header's button that opened it was. */}
      <IconButton label="Close panel (terminals keep running)" shortcut={closeHint} onClick={onClose} className="shrink-0">
        <IconPanelRightClose />
      </IconButton>
    </div>
  )
}

/** The panel with nothing open: the + menu's list, in its middle. */
export function PanelStart({ onAdd }: { onAdd: (tool: PanelTool) => void }) {
  const hints = useHints()
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-6 select-none">
      <ul className="flex w-64 max-w-full flex-col">
        {SHOWN.map(({ tool, label, icon }) => (
          <li key={tool}>
            <button
              type="button"
              onClick={() => onAdd(tool)}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-[13.5px] font-medium text-fg-muted transition-colors duration-150 hover:bg-wash hover:text-foreground touch:h-11 [&>svg]:size-4"
            >
              {icon}
              {label}
              {hints[tool] && (
                <kbd className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-[4px] bg-wash-strong px-1 font-mono text-[11px] font-normal text-fg-muted touch:hidden">
                  {hints[tool]}
                </kbd>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
