// dsh-jmemory 宿主端（host）插件：注册 system prompt 记忆区块、memory_save /
// memory_delete 两个工具，以及客户端半部读取的小型 HTTP API。
//
// 记忆文件布局（同一套目录结构，只是根不同）：
//   unified（默认，统一管理）：  <root>/projects/<projectId>/memory/{MEMORY.md, <slug>.md}
//   workspace（各个工作区）：     <workspace>/.dsh/dsh-jmemory/projects/<projectId>/memory/{MEMORY.md, <slug>.md}

import os from 'node:os'
import path from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { PLUGIN_NAME } from './core/constants'
import { registerApi } from './http'
import { registerPrompt } from './prompt'
import { registerTools } from './tools'
import { createWorkspaceScope } from './workspace'

export const name = PLUGIN_NAME
export const inject = ['systemPrompt', 'tools', 'workspaceRegistry', 'webServer']

// 未通过 config.root 指定时的默认数据根目录（用户主目录下的 .dsh/dsh-jmemory）。
const DEFAULT_ROOT = path.join(os.homedir(), '.dsh', PLUGIN_NAME)

// 插件入口：注册 system prompt 记忆区块、memory_save / memory_delete 工具和 HTTP 路由。
export function apply(ctx: Context, config: { root?: string } = {}): void {
  const root = config && config.root ? path.resolve(String(config.root)) : DEFAULT_ROOT
  // 会话 id → cwd 的兜底缓存：systemPrompt 回调里顺手记下，供 workspaceRegistry
  // 查不到该会话时仍能定位记忆目录。
  const cwdBySession = new Map<string, string>()
  const scope = createWorkspaceScope({ root, registry: ctx.workspaceRegistry, cwdBySession })

  registerPrompt(ctx, scope)
  registerTools(ctx, scope)
  registerApi(ctx, scope)
}
