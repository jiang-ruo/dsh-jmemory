// dsh-jmemory 宿主端：「会话 / 工作区 → 记忆目录」的查找收在一处，
// prompt / tools / http 三处共用同一份。

import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import { memoryDirFor } from './core/paths'
import { readSettings, type MemoryLayout } from './core/settings'

/** createWorkspaceScope 的依赖。 */
export interface WorkspaceScopeOptions {
  /** 记忆数据根目录（unified 布局下所有记忆都在它下面）。 */
  readonly root: string
  /** 宿主的工作区注册表；可能还没就绪，也可能抛错。 */
  readonly registry: WorkspaceRegistry
  /** 会话 id → cwd 的兜底缓存（由 prompt 回调写入）。 */
  readonly cwdBySession: Map<string, string>
}

/** 宿主侧共享的工作区视图。 */
export interface WorkspaceScope {
  /** 记忆数据根目录。 */
  readonly root: string
  /** 记下某个会话的 cwd，供 workspaceRegistry 查不到时兜底。 */
  rememberCwd(sessionId: string, cwd: string): void
  /** 当前布局；每次现读 settings。 */
  layout(): MemoryLayout
  /** 全部工作区（注册表不可用时为空）。 */
  all(): Workspace[]
  findById(id: string): Workspace | undefined
  findBySession(sessionId: string): Workspace | undefined
  /**
   * 工作区的主目录。记忆按工作区归属，不按目录归属：会话在主目录还是任一子目录，
   * 都落到同一份记忆上。环境读不到时返回 null。
   */
  directoryOf(workspace: Workspace): string | null
  cwdForSession(sessionId: string): string | null
  cwdForExecution(exec: ToolRunContext): string
  dirForCwd(cwd: string): string
}

export function createWorkspaceScope({ root, registry, cwdBySession }: WorkspaceScopeOptions): WorkspaceScope {
  // workspaceRegistry 可能还没就绪或抛错；取不到就当作没有工作区，别让整个 prompt 失败。
  function all(): Workspace[] {
    try {
      return registry.list()
    } catch {
      return []
    }
  }

  function findById(id: string): Workspace | undefined {
    return all().find((w) => String(w.id) === String(id))
  }

  function findBySession(sessionId: string): Workspace | undefined {
    return all().find(
      (w) => Array.isArray(w.sessionIds) && w.sessionIds.map(String).includes(String(sessionId)),
    )
  }

  // DSH 0.4 起工作区不再自带 path：目录由它拥有的默认环境给出。
  function directoryOf(workspace: Workspace): string | null {
    try {
      return registry.environments.mainDirectory(workspace.defaultEnvironmentId)
    } catch {
      return null
    }
  }

  function cwdForSession(sessionId: string): string | null {
    const ws = findBySession(sessionId)
    if (ws) {
      const dir = directoryOf(ws)
      if (dir) return dir
    }
    const cached = cwdBySession.get(String(sessionId))
    if (cached) return cached
    return null
  }

  function cwdForExecution(exec: ToolRunContext): string {
    const id = exec && exec.agent && exec.agent.id
    if (!id) throw new Error('找不到当前会话，无法确定记忆目录')
    const cwd = cwdForSession(id)
    if (!cwd) throw new Error('找不到当前工作区路径，无法确定记忆目录')
    return cwd
  }

  // 每次现读 settings：界面切换 layout 后下一次调用立即生效，不必重启。
  function layout(): MemoryLayout {
    return readSettings(root).layout
  }

  function dirForCwd(cwd: string): string {
    return memoryDirFor(root, layout(), cwd)
  }

  function rememberCwd(sessionId: string, cwd: string): void {
    cwdBySession.set(String(sessionId), cwd)
  }

  return {
    root,
    rememberCwd,
    layout,
    all,
    findById,
    findBySession,
    directoryOf,
    cwdForSession,
    cwdForExecution,
    dirForCwd,
  }
}
