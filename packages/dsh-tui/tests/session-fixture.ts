import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import { AgentModel, modelSelectionProjectionDefinition, type AgentOptions } from '@deepseek-ai/dsh-agent'
import {
  buildSessionHeader, checkSessionLog, type Session, type SessionEvent, type SessionHeaderMeta,
  type SessionId, type SessionLogOffset,
} from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'

export async function mountSessions(ctx: Context): Promise<void> {
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
}

interface SessionFixtureOptions {
  meta?: SessionHeaderMeta
  seed?: readonly SessionEvent[]
  inheritedEventCount?: SessionLogOffset
}

/** Exercise the real validation, projections and store without a filesystem. */
export function prepareSession(ctx: Context, id: SessionId, options: SessionFixtureOptions = {}, mode: 'create' | 'restore' = 'create'): Session {
  const header = buildSessionHeader(id, options.meta)
  const checked = checkSessionLog(id, header, options.seed, options.inheritedEventCount, 'snapshot')
  return ctx.sessions.prepare(new ArraySessionData(checked, ctx.sessionData), { mode })
}

export function createSession(ctx: Context, id: SessionId, options: SessionFixtureOptions = {}): Session {
  const session = prepareSession(ctx, id, options)
  ctx.effect(() => ctx.sessions.enter(session), 'test session')
  ctx.sessions.announce(session)
  return session
}

export function testModel(session: Session, options: AgentOptions = {}): AgentModel {
  const def = modelSelectionProjectionDefinition
  return new AgentModel(() => {
    let state = def.init()
    for (const event of session.snapshotEvents()) state = def.apply(state, event)
    return state
  }, session, options)
}

export function mountNativeTools(ctx: Context): void {
  ctx.tools.setRoot(new NativeToolRegistry())
}

export async function executeTool(ctx: Context, input: {
  callId: ToolCallId; name: string; arguments: unknown; signal: AbortSignal
}) {
  const { results } = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
    signal: input.signal,
  })
  if (results[0] === undefined) throw new Error('tool did not settle')
  return results[0].result
}
