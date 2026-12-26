// dsh-jmemory 宿主端：memory_save / memory_delete 两个工具。

import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { MAX_INDEX_CHARS } from './core/constants'
import { deleteMemory, upsertMemory, type MemoryInput } from './core/memory'
import type { WorkspaceScope } from './workspace'

// ----------------------------------------------------------------- 工具 ---
const textBlock = (value: unknown): ContentBlock[] => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
]

export function registerTools(ctx: Context, scope: WorkspaceScope): void {
  ctx.effect(() => ctx.tools.register({
    name: 'memory_save',
    description:
      '保存或更新一条基于文件的持久记忆（写入当前工作区的 memory 目录并同步 MEMORY.md 索引）。' +
      'name 是短小写-连字符-slug，同名即更新；description 是一行摘要；type 是 user|feedback|project|reference；' +
      'content 是事实正文（feedback/project 附 **Why:** 与 **How to apply:** 行，可用 [[name]] 链接）。' +
      `整个 MEMORY.md 上限 ${MAX_INDEX_CHARS} 字符：超限会报错且不改动旧版本。`,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'description', 'type', 'content'],
      properties: {
        name: { type: 'string', description: '短小写-连字符-slug，例如 pnpm-only' },
        description: { type: 'string', description: '一行摘要，用于判断相关性' },
        type: { type: 'string', enum: ['user', 'feedback', 'project', 'reference'] },
        content: { type: 'string', description: '记忆正文' },
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textBlock(value),
    },
    async execute(args, exec) {
      const cwd = scope.cwdForExecution(exec)
      const dir = scope.dirForCwd(cwd)
      const saved = upsertMemory(dir, args as MemoryInput)
      return `已保存记忆 ${saved.name}（${saved.type}）：${saved.file}`
    },
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'memory_delete',
    description: '删除一条基于文件的持久记忆：删除 <name>.md 并从 MEMORY.md 索引里移除对应行。不可撤销。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: { name: { type: 'string', description: '要删除的记忆 name' } },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textBlock(value),
    },
    async execute(args, exec) {
      const cwd = scope.cwdForExecution(exec)
      const dir = scope.dirForCwd(cwd)
      const removed = deleteMemory(dir, (args as { name?: unknown } | null | undefined)?.name)
      return `已删除记忆 ${removed.name}。`
    },
  }))
}
