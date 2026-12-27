// dsh-jmemory 宿主端：memory_read / memory_save / memory_delete 三个工具。
//
// 记忆文件的格式与类型语义都只写在工具参数描述里——agent 从来不手写这些文件，
// 所以提示词里不必再重复一遍 frontmatter 模板。

import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { deleteMemory, readMemory, upsertMemory, type MemoryInput } from './core/memory'
import type { WorkspaceScope } from './workspace'

// ----------------------------------------------------------------- 工具 ---
const textBlock = (value: unknown): ContentBlock[] => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
]

export function registerTools(ctx: Context, scope: WorkspaceScope): void {
  ctx.effect(() => ctx.tools.register({
    name: 'memory_read',
    description: '读取一条基于文件的持久记忆的完整正文（按 name 精确匹配，name 取自记忆索引索引）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: { name: { type: 'string', description: '要读取的记忆 name' } },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textBlock(value),
    },
    async execute(args, exec) {
      const cwd = scope.cwdForExecution(exec)
      const dir = scope.dirForCwd(cwd)
      const memory = readMemory(dir, (args as { name?: unknown } | null | undefined)?.name)
      return [
        `记忆 ${memory.name}（${memory.type || '未知'}）`,
        `摘要：${memory.description || '（无）'}`,
        '',
        memory.content,
      ].join('\n')
    },
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'memory_save',
    description:
      '保存或更新一条持久记忆。name 是短小写-连字符-slug，同名即更新；description 是一行摘要。' +
      '记忆总量超限时保存会报错，并保留旧版本。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'description', 'type', 'content'],
      properties: {
        name: { type: 'string', description: '短小写-连字符-slug，例如 pnpm-only' },
        description: {
          type: 'string',
          description: '一行摘要，用于判断相关性；正文有变化时一并更新摘要，使它概括当前正文',
        },
        type: {
          type: 'string',
          enum: ['user', 'feedback', 'project', 'reference'],
          description:
            'user = 用户是谁（角色、专业水平、偏好）；feedback = 对工作方式的指引/纠正/确认；' +
            'project = 进行中的目标或无法从代码/git 推出来的约束（相对日期换绝对日期）；' +
            'reference = 外部资源指针（URL、仪表盘、工单）',
        },
        content: {
          type: 'string',
          description:
            '记忆正文，单条不超过 5000 字符（太多就拆成多条）；' +
            'feedback / project 类型在其后附 **Why:**（为什么）和 **How to apply:**（如何应用）两行；' +
            '可用 [[name]] 链接相关记忆',
        },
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
      if (!saved.changed) return `记忆 ${saved.name} 内容没有变化（v${saved.version}），未写入。`
      const text = `已保存记忆 ${saved.name}（${saved.type}，v${saved.version}）。`
      return saved.summaryStale ? `${text}\n注意：正文变了但摘要没变，确认摘要是否仍然准确。` : text
    },
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'memory_delete',
    description: '删除一条持久记忆。不可撤销。',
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
