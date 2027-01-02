import { lazy, Suspense, useState, type ComponentProps } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { IconBranch, IconDesktop, IconPanelRightClose, IconReload, IconTerminal } from '@/icons'
import DiffPanel from '@/components/tasks/DiffPanel'
import OpenInEditor from '@/components/tasks/OpenInEditor'
import PanelNote from '@/components/tasks/PanelNote'
import type WebTaskSidebar from '@/components/tasks/TaskSidebar'
import { IconButton } from '@/components/ui/Button'
import Segmented from '@/components/ui/Segmented'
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
  onToolChange,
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
  const screen = tool === 'desktop'
  const fetching = useIsFetching({ queryKey: taskFilesKey(task.id) }) > 0 && !terminal
  const refresh = () => {
    if (terminal) return setTerminalKey((key) => key + 1)
    void queryClient.invalidateQueries({ queryKey: taskFilesKey(task.id) })
    void queryClient.invalidateQueries({ queryKey: taskGitKey(task.id) })
  }

  return (
    <div data-titlebar-cover className="flex h-full flex-col bg-background">
      <div data-titlebar className="@container flex h-12 shrink-0 items-center gap-1 border-b border-border pr-2 pl-3">
        <Segmented<'changes' | 'desktop' | 'terminal'>
          label="Panel"
          role="tablist"
          size="sm"
          variant="plain"
          value={terminal ? 'terminal' : screen ? 'desktop' : 'changes'}
          onChange={onToolChange}
          options={[
            { value: 'changes', label: 'Diff', icon: <IconBranch /> },
            { value: 'desktop', label: 'Desktop', icon: <IconDesktop /> },
            { value: 'terminal', label: 'Terminal', icon: <IconTerminal /> },
          ]}
        />
        <span className="flex-1" />
        <OpenInEditor task={task} />
        {/* The desktop has its own. */}
        {!screen && (
          <IconButton label={terminal ? 'Reconnect terminals' : 'Refresh diff'} onClick={refresh} disabled={terminal && !task.sandbox}>
            <IconReload className={fetching ? 'animate-spin' : undefined} />
          </IconButton>
        )}
        {/* The header's toggle closes it on wide screens; here the panel covers the header. */}
        <IconButton label="Close panel (terminals keep running)" onClick={onClose} className="lg:hidden">
          <IconPanelRightClose />
        </IconButton>
      </div>

      <div className={`min-h-0 flex-1 overflow-y-auto ${terminal || screen ? 'hidden' : ''}`}>
        <DiffPanel task={task} />
      </div>
      <div className={`min-h-0 flex-1 ${screen ? '' : 'hidden'}`}>{children}</div>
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
