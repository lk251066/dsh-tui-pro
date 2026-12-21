import { createSession, mountSessions, testModel, mountNativeTools } from './session-fixture.ts'
import { createUserMessage, MessageId, createMessage, LlmAttemptId, type StreamChunk, AssistantStreamAccumulator } from '@deepseek-ai/dsh-llm'
import { Context } from '@deepseek-ai/cordis'
import type { Terminal } from '@earendil-works/pi-tui'
import AgentRegistry, {
  agentEvents,
  type Agent,
  type AgentCancelCause,
  type AgentOptions,
  type AgentStatus,
  type SendOptions,
} from '@deepseek-ai/dsh-agent'
import type {
  ContentBlock,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
} from '@deepseek-ai/dsh-llm'
import CommandService from '@deepseek-ai/dsh-commands'
import { SessionId, type Session, type SessionHeader, type UserMessage } from '@deepseek-ai/dsh-session'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry, { type ToolDefinition } from '@deepseek-ai/dsh-tools'
import UserInteractionService from '@deepseek-ai/dsh-user-questions'
import { createTuiChat, type Config, type TuiRuntime } from '../src/index.ts'
import { TestSessionQueryService } from './session-query.ts'
import TuiPromptService from '../src/prompt.ts'

interface FakeAgent extends Agent {
  status: AgentStatus
  sent: ContentBlock[][]
  sentMessages: UserMessage[]
  sentOptions: (SendOptions | undefined)[]
  steered: ContentBlock[][]
  steeredIds: MessageId[]
  steeredOptions: UserMessage[]
  injected: ContentBlock[][]
  injectedOptions: UserMessage[]
  cancelled: AgentCancelCause[]
}

export interface TuiHarnessOptions {
  status?: AgentStatus
  /** Override the fake agent's next-step capability independently of status. */
  acceptsNextStep?: boolean
  config?: Config
  /** Leave the session event log empty instead of seeding one turn and step. */
  omitInitialLifecycle?: boolean
  /** Omit the harness's default fresh-session welcome. */
  omitWelcome?: boolean
  tools?: Record<string, ToolDefinition>
  configureContext?: (ctx: Context) => Promise<void>
  beforeMount?: (session: Session, ctx: Context) => void
  cwd?: string | null
  formatCwd?: TuiRuntime['formatCwd']
  gitBranch?: TuiRuntime['gitBranch']
  /** Fake-agent creation options (`provider`/`model` seed the model selector's initial target). */
  agentOptions?: AgentOptions
  contextWindow?: number
  contextTokens?: number
  now?: () => number
  catalog?: {
    providers: LlmProviderInfo[]
    models: LlmModelInfo[]
    listModels?: (provider: string) => Promise<LlmModelInfo[]>
    resolveModelInfo?: (
      provider: string,
      model: string,
    ) => Promise<Pick<LlmResolvedModelInfo, 'context' | 'reasoning' | 'inputModalities'>>
  }
  /** Provide a fake `sessionPersistence` service so resume surfaces can list sessions. */
  sessionPersistence?: {
    list(): Promise<SessionHeader[]>
    load?(id: ReturnType<typeof SessionId>): Promise<{ meta: SessionHeader; events: ReturnType<Session['snapshotEvents']> }>
    /** Per-session artifact location for mtime-based activity; defaults to none. */
    locate?(meta: SessionHeader): { kind: string; path: string } | undefined
  }
  handoffResume?: TuiRuntime['handoffResume']
  /** Host-supplied exit line; absent exercises the no-message path. */
  goodbyeMessage?: TuiRuntime['goodbyeMessage']
  /** Set false to exercise the optional session-query degradation path. */
  mountSessionQuery?: boolean
}

/** The fake inbox the harness exposes for queue-dock suites. */
export interface FakeInbox {
  readonly nextStep: readonly UserMessage[]
  readonly nextTurn: readonly UserMessage[]
  replace(id: MessageId, message: UserMessage): boolean
  remove(id: MessageId): boolean
  seed(target: 'next-step' | 'next-turn', messages: UserMessage[]): void
}

export interface TuiHarness<TerminalType extends Terminal, Exit extends (code: number) => void> {
  ctx: Context
  session: Session
  agent: FakeAgent
  /** The fake inbox's lanes; seed with `inbox.seed('next-step', [message])`. */
  inbox: FakeInbox
  terminal: TerminalType
  exit: Exit
  controller: ReturnType<typeof createTuiChat>
}

/**
 * Compose the production TUI around an in-memory session and controllable agent.
 * @param terminal - Terminal boundary driven by the test.
 * @param exit - Process-exit observer.
 * @param options - Initial session, agent, tool, and TUI configuration.
 * @returns The mounted TUI and every boundary the test may drive or inspect.
 */
export async function createTuiTestHarness<TerminalType extends Terminal, Exit extends (code: number) => void>(
  terminal: TerminalType,
  exit: Exit,
  options: TuiHarnessOptions = {},
): Promise<TuiHarness<TerminalType, Exit>> {
  const ctx = new Context()
  await mountSessions(ctx)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(CommandService)
  await ctx.plugin(UserInteractionService)
  await ctx.plugin(TuiPromptService)
  const catalog = options.catalog ?? {
    providers: [{ id: 'deepseek-official', name: 'DeepSeek' }],
    models: [
      { provider: 'deepseek-official', id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
      { provider: 'deepseek-official', id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    ],
  }
  ctx.provide('tokenMeter', {
    measure() {
      return { totalTokens: options.contextTokens ?? 0 }
    },
  } as never)
  if (options.configureContext === undefined) {
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRegistry)
    mountNativeTools(ctx)
    for (const tool of Object.values(options.tools ?? {})) ctx.tools.register(tool)
  } else {
    await options.configureContext(ctx)
  }
  // A configureContext may mount the real LlmService; only fill the
  // advisory-catalog stub when none was provided.
  if (ctx.get('llm') === undefined) {
    ctx.provide('llm', {
      listProviders() {
        return catalog.providers.map(provider => ({ ...provider }))
      },
      listModels(provider: string) {
        return catalog.listModels?.(provider)
          ?? Promise.resolve(catalog.models.filter(model => model.provider === provider).map(model => ({ ...model })))
      },
      async resolveModelInfo(provider: string, model: string) {
        const advertised = catalog.models.find(candidate =>
          candidate.provider === provider && candidate.id === model)
        const capabilities = await (catalog.resolveModelInfo?.(provider, model)
          ?? Promise.resolve({
            context: { contextWindow: options.contextWindow ?? 128_000 },
          }))
        return {
          provider,
          id: model,
          name: advertised?.name ?? model,
          ...advertised?.description === undefined ? {} : { description: advertised.description },
          ...capabilities,
        }
      },
    } as never)
  }
  if (ctx.get('systemPrompt') === undefined) await ctx.plugin(SystemPrompt)
  // Mirror the host agent loop's capture of a step's selected route.
  ctx.systemPrompt.variable('provider', context => context.modelSelection?.provider ?? context.agent?.options.provider)
  ctx.systemPrompt.variable('model', context => context.modelSelection?.model ?? context.agent?.options.model)
  if (options.sessionPersistence !== undefined) {
    const persistence = options.sessionPersistence
    const snapshot = (header: SessionHeader) => ({
      header, revision: 'fixture', location: persistence.locate?.(header),
    })
    const load = async (id: SessionId) => {
      if (persistence.load === undefined) throw new Error('session not found')
      return persistence.load(id)
    }
    ctx.provide('sessionPersistence', {
      identity: Symbol('test persistence'),
      list: async () => (await persistence.list()).map(snapshot),
      stat: async (id: SessionId) => {
        const header = (await persistence.list()).find(item => item.id === id)
        return header && snapshot(header)
      },
      open: async (id: SessionId) => {
        const stored = await load(id)
        return {
          header: stored.meta, inheritedEventCount: 0, revision: 'fixture',
          read: async () => ({ events: stored.events, eventState: 'snapshot' }),
          close: async () => {},
        }
      },
      load,
    } as never)
  }
  if (options.mountSessionQuery !== false && ctx.get('sessionQuery') === undefined) {
    await ctx.plugin(TestSessionQueryService)
  }
  const sessionId = SessionId('main-session')
  const session = createSession(ctx,
    sessionId,
    options.cwd === null ? undefined : { meta: { cwd: options.cwd ?? '/workspace' } },
  )
  if (ctx.get('workspaceRegistry') === undefined) {
    const workspaces: Array<{
      id: string
      path: string
      title: string
      createdAt: string
      updatedAt: string
      sessionIds: ReturnType<typeof SessionId>[]
      attachSession(id: ReturnType<typeof SessionId>): Promise<void>
      detachSession(id: ReturnType<typeof SessionId>): Promise<void>
    }> = []
    const createWorkspace = (path: string) => {
      const existing = workspaces.find(workspace => workspace.path === path)
      if (existing !== undefined) return existing
      const workspace = {
        id: `workspace-${workspaces.length + 1}`,
        path,
        title: path.replaceAll('\\', '/').split('/').at(-1) || path,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
        sessionIds: [] as ReturnType<typeof SessionId>[],
        async attachSession(id: ReturnType<typeof SessionId>): Promise<void> {
          if (!this.sessionIds.includes(id)) this.sessionIds.unshift(id)
        },
        async detachSession(id: ReturnType<typeof SessionId>): Promise<void> {
          const index = this.sessionIds.indexOf(id)
          if (index >= 0) this.sessionIds.splice(index, 1)
        },
      }
      workspaces.push(workspace)
      return workspace
    }
    if (session.header.cwd !== undefined) {
      createWorkspace(session.header.cwd).sessionIds.push(session.id)
    }
    ctx.provide('workspaceRegistry', {
      list: () => [...workspaces],
      resolveByPath: (path: string) => Promise.resolve(workspaces.find(workspace => workspace.path === path)),
      create: (path: string) => Promise.resolve(createWorkspace(path)),
    } as never)
  }
  if (options.omitInitialLifecycle !== true) {
    session.append('turn/start', {
      turn: 1,
      trigger: { kind: 'message', source: { kind: 'user' } },
    })
    session.append('step/start', { turn: 1, step: 1 })
  }
  options.beforeMount?.(session, ctx)
  const sent: ContentBlock[][] = []
  const sentMessages: UserMessage[] = []
  const steered: ContentBlock[][] = []
  const steeredIds: MessageId[] = []
  const sentOptions: (SendOptions | undefined)[] = []
  const steeredOptions: UserMessage[] = []
  const injected: ContentBlock[][] = []
  const injectedOptions: UserMessage[] = []
  const cancelled: AgentCancelCause[] = []
  // Fake inbox: array-backed lanes the queue-dock suites can seed and splice.
  const inboxSteps: UserMessage[] = []
  const inboxTurns: UserMessage[] = []
  const fakeInbox = {
    get nextStep() {
      return [...inboxSteps] as readonly UserMessage[]
    },
    get nextTurn() {
      return [...inboxTurns] as readonly UserMessage[]
    },
    get hasPending() {
      return inboxSteps.length > 0 || inboxTurns.length > 0
    },
    replace(messageId: MessageId, newMessage: UserMessage) {
      const index = inboxSteps.findIndex(message => message.id === messageId)
      if (index >= 0) { inboxSteps[index] = newMessage; return true }
      const turnIndex = inboxTurns.findIndex(message => message.id === messageId)
      if (turnIndex >= 0) { inboxTurns[turnIndex] = newMessage; return true }
      return false
    },
    remove(messageId: MessageId) {
      const index = inboxSteps.findIndex(message => message.id === messageId)
      if (index >= 0) { inboxSteps.splice(index, 1); return true }
      const turnIndex = inboxTurns.findIndex(message => message.id === messageId)
      if (turnIndex >= 0) { inboxTurns.splice(turnIndex, 1); return true }
      return false
    },
    splice(target: 'next-step' | 'next-turn', start: number, deleteCount: number, inserted: UserMessage[]) {
      const lane = target === 'next-step' ? inboxSteps : inboxTurns
      return lane.splice(start, deleteCount, ...inserted)
    },
    clear() {
      inboxSteps.length = 0
      inboxTurns.length = 0
    },
    seed(target: 'next-step' | 'next-turn', messages: UserMessage[]) {
      ;(target === 'next-step' ? inboxSteps : inboxTurns).push(...messages)
    },
  }
  const agentOptions = options.agentOptions ?? { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  const agent: FakeAgent = {
    id: sessionId,
    options: agentOptions,
    model: testModel(session, agentOptions),
    session,
    inbox: fakeInbox as never,
    status: options.status ?? 'idle',
    get acceptsNextStep() {
      return options.acceptsNextStep ?? this.status === 'running'
    },
    ctx,
    sent,
    sentMessages,
    sentOptions,
    steered,
    steeredIds,
    steeredOptions,
    injected,
    injectedOptions,
    cancelled,
    send(input, options) {
      sent.push(input.content)
      sentMessages.push(input)
      sentOptions.push(options)
      return input.id
    },
    updateInbox: () => 'not-found',
    followup(input) {
      sent.push(input.content)
      sentMessages.push(input)
      sentOptions.push(undefined)
      return input.id
    },
    steer(input) {
      steered.push(input.content)
      steeredOptions.push(input)
      const id = input.id
      steeredIds.push(id)
      return { outcome: Promise.resolve({ status: 'admitted' as const, turn: 1, step: 1 }) }
    },
    inject(input) {
      injected.push(input.content)
      injectedOptions.push(input)
      return input.id
    },
    reserveTurnAdmission: () => undefined,
    cancel(cause) {
      cancelled.push(cause)
    },
    whenIdle() {
      return Promise.resolve()
    },
  }
  await ctx.agents.register(agent)
  const controller = createTuiChat(ctx, Object.assign({
    ...options.omitWelcome === true ? {} : { welcome: 'Coding agent ready.' },
    sessionId,
    theme: { color: false },
  }, options.config), {
    terminal,
    exit,
    // Default to the real clock (runtime.now falls back to Date.now) so the
    // elapsed-status suites can drive time via timers or Date.now spies; a
    // test pins the clock only by passing `now` explicitly.
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.formatCwd === undefined ? {} : { formatCwd: options.formatCwd }),
    ...(options.handoffResume === undefined ? {} : { handoffResume: options.handoffResume }),
    ...(options.goodbyeMessage === undefined ? {} : { goodbyeMessage: options.goodbyeMessage }),
    gitBranch: options.gitBranch ?? (() => 'tui-staging'),
  })
  return { ctx, session, agent, inbox: fakeInbox, terminal, exit, controller }
}

/** Dispose the mounted TUI before its owning Cordis context. */
export async function disposeTuiTestHarness(
  setup: Pick<TuiHarness<Terminal, (code: number) => void>, 'controller' | 'ctx'>,
): Promise<void> {
  await setup.controller.dispose()
  await setup.ctx.fiber.dispose()
}

/** Append a production-shaped user message to the active session surface. */
export function appendUser(session: Session, text: string): void {
  session.append('user/message', createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }), { surfaceOp: 'append' })
}

/** Append a production-shaped assistant message to the active session surface. */
export function appendAssistant(
  session: Session,
  content: ContentBlock[],
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number },
  position: { turn: number; step: number } = { turn: 1, step: 1 },
): void {
  const current = attempts.get(session)
  const event = session.append('assistant/message', {
    stream: [...(current?.stream.snapshot() ?? [])],
    ...position,
    message: createMessage({
      role: 'assistant',
      content,
      source: { kind: 'model', provider: 'mock', model: 'deepseek-v4-flash' },
    }),
    ...usage === undefined ? {} : { usage },
  }, { surfaceOp: 'append' })
  if (current !== undefined) {
    agentEvents(current.agent.ctx, current.agent).emit('agent/assistant-stream', {
      frame: { type: 'end', attemptId: current.id, revision: ++current.revision, index: current.index,
        outcome: { kind: 'committed', eventType: 'assistant/message', seq: event.seq } },
    })
    attempts.delete(session)
  }
}

interface TestAttempt {
  turn: number
  step: number
  agent: Agent
  id: LlmAttemptId
  index: number
  revision: number
  stream: AssistantStreamAccumulator
}
const attempts = new WeakMap<Session, TestAttempt>()

/** Feed the real scoped frame event, never synthetic chunk events in session storage. */
export function emitChunk(agent: Agent, { turn, step, chunk }: { turn: number; step: number; chunk: StreamChunk }): void {
  const events = agentEvents(agent.ctx, agent)
  let current = attempts.get(agent.session)
  if (!current || current.turn !== turn || current.step !== step) {
    const id = LlmAttemptId([agent.id, turn, step].join(':'))
    current = { turn, step, agent, id, revision: 1, index: 0, stream: new AssistantStreamAccumulator() }
    attempts.set(agent.session, current)
    events.emit('agent/assistant-stream', { frame: { type: 'start', attemptId: id, revision: 1, turn, step } })
  }
  const time = Date.now()
  current.stream.push({ chunk, time })
  events.emit('agent/assistant-stream', {
    frame: { type: 'chunk', attemptId: current.id, revision: ++current.revision, index: current.index++, chunk, time },
  })
}

export function logAttempt(session: Session, { turn, step, chunk }: { turn: number; step: number; chunk: StreamChunk }): void {
  session.append('assistant/attempt', { turn, step, stream: [{ type: 'chunk', time: Date.now(), chunk }] })
}
