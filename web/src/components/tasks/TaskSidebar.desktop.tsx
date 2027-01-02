import { lazy, Suspense, useState, type ComponentProps } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { IconPanelRightClose, IconReload, IconTerminal } from '@/icons'
import DiffPanel from '@/components/tasks/DiffPanel'
import OpenInEditor from '@/components/tasks/OpenInEditor'
import { PanelBar, PanelStart } from '@/components/tasks/PanelBar'
import PanelNote from '@/components/tasks/PanelNote'
import type WebTaskSidebar from '@/components/tasks/TaskSidebar'
import { IconButton } from '@/components/ui/Button'
import { Loading } from '@/components/ui/Spinner'
import { taskFilesKey, taskGitKey } from '@/hooks/useTasks'

// xterm.js only loads once someone opens a terminal.
const TerminalPanel = lazy(() => import('@/components/tasks/TerminalPanel'))

/**
 * The task's right panel in the desktop app: what changed, the sandbox's desktop
 * (as `children`) and terminals. No file tree, search or git tools: those are
 * the user's own editor's.
 */
export default function TaskSidebar({
  task,
  visible,
  tool,
  bar,
  terminalStarted,
  terminals,
  onTerminalsChange,
  terminalQuiet,
  onTerminalKill,
  onClose,
  children,
}: ComponentProps<typeof WebTaskSidebar>) {
  const queryClient = useQueryClient()
  /** Bumped to reconnect the terminals (their shells keep running). */
  const [terminalKey, setTerminalKey] = useState(0)
  const terminal = tool === 'terminal'
  const diff = tool === 'changes'
  const fetching = useIsFetching({ queryKey: taskFilesKey(task.id) }) > 0 && !terminal
  const refresh = () => {
    if (terminal) return setTerminalKey((key) => key + 1)
    void queryClient.invalidateQueries({ queryKey: taskFilesKey(task.id) })
    void queryClient.invalidateQueries({ queryKey: taskGitKey(task.id) })
  }

  return (
    <div data-titlebar-cover className="flex h-full flex-col bg-background">
      <PanelBar state={bar}>
        <OpenInEditor task={task} />
        {/* The desktop has its own. */}
        {(diff || terminal) && (
          <IconButton label={terminal ? 'Reconnect terminals' : 'Refresh diff'} onClick={refresh} disabled={terminal && !task.sandbox}>
            <IconReload className={fetching ? 'animate-spin' : undefined} />
          </IconButton>
        )}
        {/* The header's toggle closes it on wide screens; here the panel covers the header. */}
        <IconButton label="Close panel (terminals keep running)" onClick={onClose} className="lg:hidden">
          <IconPanelRightClose />
        </IconButton>
      </PanelBar>

      {!tool && (
        <div className="min-h-0 flex-1">
          <PanelStart onAdd={bar.onAdd} />
        </div>
      )}
      {bar.tabs.includes('changes') && (
        <div className={`min-h-0 flex-1 overflow-y-auto ${diff ? '' : 'hidden'}`}>
          <DiffPanel task={task} />
        </div>
      )}
      <div className={`min-h-0 flex-1 ${tool === 'desktop' ? '' : 'hidden'}`}>{children}</div>
      {terminal && !task.sandbox && (
        <div className="min-h-0 flex-1">
          <PanelNote icon={<IconTerminal />} title="No sandbox yet" hint="A terminal opens once the task's sandbox starts" />
        </div>
      )}
      {terminalStarted && !!task.sandbox && (
        <div className={`min-h-0 flex-1 ${terminal ? '' : 'hidden'}`}>
          <Suspense fallback={<Loading className="h-full" />}>
            <TerminalPanel
              key={terminalKey}
              taskId={task.id}
              visible={visible && terminal}
              saved={terminals}
              onTabsChange={onTerminalsChange}
              quiet={terminalQuiet && terminalKey === 0}
              onKill={onTerminalKill}
            />
          </Suspense>
        </div>
      )}
    </div>
  )
}
