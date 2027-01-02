import { lazy, Suspense, useState, type ReactNode } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { IconPanelRightClose, IconReload, IconTerminal } from '@/icons'
import { PanelBar, PanelStart, type PanelTabsState } from '@/components/tasks/PanelBar'
import PanelNote from '@/components/tasks/PanelNote'
import { FileTree } from '@/components/tasks/FileEditor'
import SearchPanel from '@/components/tasks/SearchPanel'
import { IconButton } from '@/components/ui/Button'
import { cx } from '@/components/ui/cx'
import { Loading } from '@/components/ui/Spinner'
import type { OpenOptions } from '@/hooks/useEditorTabs'
import type { SavedTerminals, SidebarTab } from '@/lib/taskLayout'
import { listsFiles, type PanelTool } from '@/lib/taskPanel'
import { taskFilesKey, taskGitKey, type Task } from '@/hooks/useTasks'

const REFRESH_LABEL: Record<SidebarTab, string> = {
  files: 'Refresh files',
  search: 'Refresh search results',
  changes: 'Refresh changes',
  terminal: 'Reconnect terminals',
}

// xterm.js only loads once someone opens a terminal.
const TerminalPanel = lazy(() => import('@/components/tasks/TerminalPanel'))

/**
 * The task's right panel, everything but the chat: the file tree, search, the
 * changed files and terminals, and (as `children`) the editor, browser and
 * desktop, each in a tab. What has a tab stays mounted while you switch (or hide
 * the panel), so open folders stay open and shells keep running.
 */
export default function TaskSidebar({
  task,
  visible,
  tool,
  bar,
  split,
  selectedFile,
  onOpenFile,
  onFilesRemoved,
  searchNonce,
  terminalStarted,
  terminals,
  onTerminalsChange,
  terminalQuiet,
  onTerminalKill,
  onClose,
  children,
}: {
  task: Task
  /** The panel is on screen. */
  visible: boolean
  /** The tab showing, or null with none open. */
  tool: PanelTool | null
  bar: PanelTabsState
  /** Wide enough for the editor beside the file lists. */
  split: boolean
  selectedFile: string | null
  onOpenFile: (path: string, options?: OpenOptions) => void
  /** Files deleted or renamed in the explorer. */
  onFilesRemoved: (paths: string[], renamedTo?: string) => void
  /** Changes when ⌘⇧F asks for the search box. */
  searchNonce: number
  terminalStarted: boolean
  /** The task's terminal tabs, as last left. */
  terminals: SavedTerminals | null
  onTerminalsChange: (terminals: SavedTerminals) => void
  /** The terminals opened with the page, not by a click: they don't take the keyboard. */
  terminalQuiet: boolean
  /** Every terminal was closed. */
  onTerminalKill: () => void
  onClose: () => void
  /** The editor, browser and desktop, each hiding itself when it isn't the tool. */
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const listShown = listsFiles(tool) || tool === 'terminal'
  const beside = split && listsFiles(tool)
  /** Bumped to reconnect the terminals (their shells keep running). */
  const [terminalKey, setTerminalKey] = useState(0)
  const fetching =
    useIsFetching({
      queryKey: tool === 'changes' ? taskGitKey(task.id) : [...taskFilesKey(task.id), tool === 'search' ? 'search' : 'dir'],
    }) > 0 && tool !== 'terminal'
  /** Reloads what the open tab shows. */
  const refresh = () => {
    if (tool === 'terminal') return setTerminalKey((key) => key + 1)
    if (tool === 'search') return void queryClient.invalidateQueries({ queryKey: [...taskFilesKey(task.id), 'search'] })
    void queryClient.invalidateQueries({ queryKey: [...taskFilesKey(task.id), 'dir'] })
    if (tool === 'changes') void queryClient.invalidateQueries({ queryKey: taskGitKey(task.id) })
  }
  return (
    <div className="flex h-full flex-col bg-background">
      <PanelBar state={bar}>
        {/* The browser and desktop have their own. */}
        {listShown && (
          <IconButton label={REFRESH_LABEL[tool as SidebarTab]} onClick={refresh} disabled={tool === 'terminal' && !task.sandbox}>
            <IconReload className={fetching ? 'animate-spin' : undefined} />
          </IconButton>
        )}
        {/* The header's toggle closes it on wide screens; here the panel covers the header. */}
        <IconButton label="Close panel (terminals keep running)" onClick={onClose} className="lg:hidden">
          <IconPanelRightClose />
        </IconButton>
      </PanelBar>

      <div className="flex min-h-0 flex-1">
        <div
          className={cx(
            'min-h-0 min-w-0 flex-col',
            listShown ? 'flex' : 'hidden',
            beside ? 'w-60 shrink-0 border-r border-border' : 'flex-1',
          )}
        >
          {(['files', 'changes'] as const)
            .filter((mode) => bar.tabs.includes(mode))
            .map((mode) => (
              <div key={mode} className={`min-h-0 flex-1 overflow-auto ${tool === mode ? '' : 'hidden'}`}>
                <FileTree
                  task={task}
                  mode={mode === 'files' ? 'all' : 'changes'}
                  selected={selectedFile}
                  onOpen={onOpenFile}
                  onRemoved={onFilesRemoved}
                />
              </div>
            ))}

          {bar.tabs.includes('search') && (
            <div className={`min-h-0 flex-1 ${tool === 'search' ? '' : 'hidden'}`}>
              <SearchPanel task={task} focusNonce={searchNonce} onOpen={onOpenFile} />
            </div>
          )}

          {tool === 'terminal' && !task.sandbox && (
            <div className="min-h-0 flex-1">
              <PanelNote icon={<IconTerminal />} title="No sandbox yet" hint="A terminal opens once the task's sandbox starts" />
            </div>
          )}
          {terminalStarted && !!task.sandbox && (
            <div className={`min-h-0 flex-1 ${tool === 'terminal' ? '' : 'hidden'}`}>
              <Suspense fallback={<Loading className="h-full" />}>
                <TerminalPanel
                  key={terminalKey}
                  taskId={task.id}
                  visible={visible && tool === 'terminal'}
                  saved={terminals}
                  onTabsChange={onTerminalsChange}
                  quiet={terminalQuiet && terminalKey === 0}
                  onKill={onTerminalKill}
                />
              </Suspense>
            </div>
          )}
        </div>
        <div className={cx('min-h-0 min-w-0 flex-1', (!tool || (listShown && !beside)) && 'hidden')}>{children}</div>
        {!tool && (
          <div className="min-w-0 flex-1">
            <PanelStart onAdd={bar.onAdd} />
          </div>
        )}
      </div>
    </div>
  )
}
