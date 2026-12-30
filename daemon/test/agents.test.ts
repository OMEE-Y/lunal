import type { AgentEventEnvelope } from '@lunal/shared'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DRIVERS, registerAgents } from '../src/agents/index.ts'
import type { Driver, DriverFactory, Emit, RunOutcome, RunRequest } from '../src/agents/driver.ts'
import type { Rpc } from '../src/rpc.ts'

/*
 * What the daemon makes of an agent's turns: one run, from the message that
 * started it to its end, whatever the user sends meanwhile. The agent here
 * is a stand-in that does as each test says.
 */

vi.mock('../src/login-path.ts', () => ({ withLoginPath: async () => {} }))
// Needs Bun, as it's imported.
vi.mock('../src/agents/tool-bridge.ts', () => ({ ToolBridge: class {} }))

/** The stand-in: every turn it's given, for the test to end. */
class Agent implements Driver {
  turns: { request: RunRequest; end: (outcome: RunOutcome) => void }[] = []
  steers: unknown[] = []
  closed = false
  async run(request: RunRequest) {
    return new Promise<RunOutcome>((end) => this.turns.push({ request, end }))
  }
  async steer(parts: unknown) {
    this.steers.push(parts)
    return true
  }
  stop() {
    this.turns.at(-1)!.end({ result: 'stopped' })
  }
  reply() {}
  close() {
    this.closed = true
  }
}

let agents: Agent[] = []
let events: AgentEventEnvelope[] = []
let call: (method: string, params: unknown) => Promise<any>
const real = DRIVERS.codex
let chats = 0
let chatId = ''

beforeEach(() => {
  agents = []
  events = []
  chatId = `chat-${++chats}`
  DRIVERS.codex = (() => {
    const agent = new Agent()
    agents.push(agent)
    return agent
  }) as DriverFactory
  const methods = new Map<string, (params: unknown) => Promise<unknown>>()
  registerAgents({
    on: (name: string, handler: (params: unknown) => Promise<unknown>) => methods.set(name, handler),
    onNotify: (name: string, handler: (params: unknown) => void) => methods.set(name, async (params) => handler(params)),
    emit: (name: string, data: unknown) => void (name === 'agent.event' && events.push(data as AgentEventEnvelope)),
  } as unknown as Rpc)
  call = (method, params) => methods.get(method)!(params)
})
afterEach(() => void (DRIVERS.codex = real))

const text = (value: string) => [{ kind: 'text' as const, text: value }]
const start = (runId: string, prompt = 'go') =>
  call('agent.start', { chatId, runId, agent: 'codex', cwd: '/tmp', env: {}, prompt: { parts: text(prompt), access: 'full' } })
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const types = () => events.map(({ event }) => event.type)
const limits = { windows: [{ id: 'weekly', label: 'Weekly', usedPercent: 4 }], at: 1 }

test('what’s read about the account after a run comes after its end, and nothing else does', async () => {
  await start('late-1')
  const { request, end } = agents[0]!.turns[0]!
  const emit: Emit = request.emit
  end({ result: 'done' })
  await settle()
  expect(types()).toEqual(['run.start', 'run.end'])
  emit({ type: 'limits', limits })
  emit({ type: 'notice', level: 'info', text: 'too late' })
  expect(types()).toEqual(['run.start', 'run.end', 'limits'])
  expect(events.map(({ seq }) => seq)).toEqual([1, 2, 3])
  // The chat is free as soon as the run ends.
  await start('late-2')
  expect(agents).toHaveLength(1)
  expect(agents[0]!.turns).toHaveLength(2)
})
