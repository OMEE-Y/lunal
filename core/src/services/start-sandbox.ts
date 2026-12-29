import { DAEMON_TERMINAL_PORT } from '@lunal/shared'
import type { Environment, Sandbox } from '../generated/prisma/client.js'
import { newId } from '../lib/id.js'
import type { MachineSize, SandboxOs } from '../sandbox/types.js'
import { ensureDaemon } from './daemon-service.js'
import { dropSavedMachine, savedMachine } from './environment-snapshots.js'
import { environmentVars } from './environment-service.js'
import type { RepoRef } from './github-service.js'
import { createSandbox, destroySandbox } from './sandbox-service.js'
import { noteSharedVars } from './sandbox-vars.js'
import { releaseSpares } from './spare-sandboxes.js'

/**
 * Task sandboxes pause after the user's idle timeout and resume when used.
 * Providers that can't pause keep them this long instead.
 */
const TASK_SANDBOX_TIMEOUT_MS = 60 * 60_000

export interface StartSandboxInput {
  credentialId: string
  size: string | null
  os: string | null
  environment: Environment | null
  repos: RepoRef[]
  /** Only a plain one: the task's saved work is put in it. */
  plain?: boolean
  /** For one that waits for its task. */
  purpose?: 'warm'
  /** Called with its id before it's made (again with another, when the first try fails). */
  onId?: (id: string) => void
}

/**
 * Makes a sandbox for a task: from its environment's saved machine where
 * there's one, connected already; else, or if that doesn't work, a plain one.
 */
export const startSandbox = async (userId: string, input: StartSandboxInput): Promise<Sandbox> => {
  const { credentialId, size, os, environment, repos, purpose, onId } = input
  const vars = environment ? environmentVars(environment) : undefined
  const create = (snapshot?: string) => {
    const id = newId()
    onId?.(id)
    const made = createSandbox(userId, {
      id,
      purpose,
      credentialId,
      snapshot,
      timeoutMs: TASK_SANDBOX_TIMEOUT_MS,
      pauseWhenIdle: true,
      size: (size as MachineSize | null) ?? undefined,
      os: (os as SandboxOs | null) ?? undefined,
      env: vars,
      // Where a provider opens ports only when a sandbox is made: for terminals straight from the daemon.
      ports: [DAEMON_TERMINAL_PORT],
    })
    return { id, made }
  }
  const createPlain = async () => {
    const sandbox = await create().made.catch(async (error: unknown) => {
      // The account may be at its limit because of ones Lunal has going there for no task: those give way.
      if (purpose || !(await releaseSpares(userId, credentialId))) throw error
      return create().made
    })
    if (vars) await noteSharedVars(sandbox.id, vars)
    return sandbox
  }

  const saved = environment && !input.plain ? await savedMachine(environment, { credentialId, size, os }, repos) : null
  if (!saved) return createPlain()
  const { id, made } = create(saved.externalId)
  try {
    const sandbox = await made
    await ensureDaemon(userId, id)
    // Its shared variables aren't noted: not every provider sets them on a saved machine, so they go with each agent and terminal.
    return sandbox
  } catch (error) {
    await destroySandbox(userId, id).catch(() => {})
    const sandbox = await createPlain()
    // The plain one works, so the saved one was at fault, not the account or the provider.
    void dropSavedMachine(userId, saved, error).catch(() => {})
    return sandbox
  }
}
