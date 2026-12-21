/**
 * Workspace-aware agent-loop launcher for the bundled terminal profile.
 * @module @lk251066/dsh-tui/workspace-agent-loop
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-loop'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import z from '@deepseek-ai/schemastery'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-workspace'

/** Exact project session selected before the terminal front door mounts. */
export interface TuiWorkspaceStartup {
  readonly sessionId: SessionId
  readonly cwd: string
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    'tui/start-failed'(failure: { sessionId: SessionId; error: unknown }): void
  }
  interface Context {
    /** Workspace-selected project session for this terminal process. */
    tuiWorkspaceStartup: TuiWorkspaceStartup
  }
}

/** Context key supplied after the selected session is live and durably attached. */
export const TUI_WORKSPACE_STARTUP_KEY = 'tuiWorkspaceStartup'

/** Cordis plugin name. */
export const name = 'workspace-agent-loop'

/** Workspace state and agent lifecycle services must be ready before selection. */
export const inject = ['workspaceRegistry', 'agents', 'agentLoop', 'agentDefaultModel']

/** The host owns model settings and the agent factory. */
export interface Config {
  cwd?: string
}
export const Config: z<Config> = z.object({ cwd: z.string() })

/** Open the first active project session, or create one in this workspace. */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const cwd = config.cwd ?? process.cwd()
  const agentOptions = ctx.agentDefaultModel.currentSelection()

  // A previous version could leave the permanent assistant in the project list.
  for (const workspace of ctx.workspaceRegistry.list()) {
    if (workspace.sessionIds.includes(SessionId('assistant'))) {
      await workspace.detachSession(SessionId('assistant'))
    }
  }

  const workspace = await ctx.workspaceRegistry.resolveByPath(cwd)
    ?? await ctx.workspaceRegistry.create(cwd)
  const first = workspace.sessionIds[0]
  const selected = first ?? SessionId(`session-${randomUUID()}`)
  let handle: AgentHandle | undefined
  try {
    handle = first !== undefined
      ? await ctx.agents.resume({ resumeSessionId: selected, agentOptions })
      : await ctx.agents.create({ sessionId: selected, seed: [], meta: { cwd: workspace.path }, agentOptions })
    if (first === undefined) await workspace.attachSession(handle.agent.session.id)
  } catch (error) {
    // A failed workspace write must not leave an orphaned running agent.
    if (handle !== undefined) await handle.dispose()
    ctx.emit('tui/start-failed', { sessionId: selected, error })
    throw error
  }
  ctx.provide(TUI_WORKSPACE_STARTUP_KEY, {
    sessionId: handle.agent.session.id,
    cwd: handle.agent.session.header.cwd ?? workspace.path,
  })
}
