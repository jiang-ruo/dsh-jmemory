// dsh-jmemory 宿主端：注入 system prompt 的两段记忆区块（静态规则 + 动态索引）。

import type { Context } from '@deepseek-ai/cordis'
import { PLUGIN_NAME } from './core/constants'
import { ensureMemoryDir, readIndex } from './core/files'
import type { WorkspaceScope } from './workspace'

// 两个 section 的名字。静态规则排在索引之前（899 < 900），首次装配时顺序正确；
// 会话中途启用时两者作为同一条增量一起追加，相对顺序也保持不变。
const RULES_SECTION = `${PLUGIN_NAME}:rules`
const INDEX_SECTION = `${PLUGIN_NAME}:index`

// ------------------------------------------------------------------------ 提示词 ---
// 提示词拆成两段注入，按「会不会变」切分：
//   1) MEMORY_RULES —— 静态规则（格式约定 + 保存规则）。常量字符串，装配比较时永不变化，
//      整个会话只出现一次，记忆写入不会把它重新发一遍。
//   2) buildMemoryIndex —— 动态索引（目录 + 当前 MEMORY.md）。只有它随记忆变化，
//      DSH 也只把这一个 section 作为增量追加到历史里。
//
// 提示词正文就是下面两段模板字符串，改文案直接改它们。
// 注意：模板字符串里的反引号要写成 \`，Markdown 行内代码和 ``` 围栏都算。

// 静态规则段：不含目录、不含索引，只讲约定。
// 工具签名、参数、记忆文件格式与 type 语义都不在这里——它们随工具声明每轮下发；
// 这里只留 schema 表达不了的行为约束（不绕过工具、去重、什么不该存）。
// 记忆的存储形态（目录、索引文件、文件名）一律不描述：agent 只用工具，不需要知道。
export const MEMORY_RULES = `# 记忆

你拥有跨会话的持久记忆，下面是已保存的条目。

记忆只能用 memory_read / memory_save / memory_delete 读写，不要直接改文件。

- 保存前先看下面的条目：已有覆盖同一主题的就更新，不要新建重复条目。
- 仓库已有的内容（代码结构、历史修复、git 历史、CLAUDE.md）和只与当前对话相关的内容，都不保存。`

// 动态索引段：只给模型「名字 — 摘要」列表。磁盘上的索引文件仍是 Markdown 链接格式（给人看），
// 这里把链接与文件名剥掉——agent 只需要知道有哪些记忆，不需要知道记忆是怎么存的。
// 超限不在提示词里预告，交给 memory_save 在真正写入时直接报错。
export function buildMemoryIndex(indexText: string): string {
  const entries: string[] = []
  for (const line of indexText.split(/\r?\n/)) {
    const match = /^\s*-\s*\[([^\]]+)\]\([^)]*\)\s*[—-]?\s*(.*)$/.exec(line)
    if (match === null) continue
    const name = match[1] ?? ''
    const description = (match[2] ?? '').trim()
    entries.push(description.length > 0 ? `- ${name} — ${description}` : `- ${name}`)
  }
  return entries.length > 0 ? entries.join('\n') : '(暂无记忆)'
}

export function registerPrompt(ctx: Context, scope: WorkspaceScope): void {
  // 静态规则：text 是常量字符串，装配比较时永远判定「没变」，全程只注入一次。
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: RULES_SECTION,
      order: 899,
      interpolate: false,
      text: MEMORY_RULES,
    }),
  )

  // 动态索引：每个模型步骤重新求值；只有它变化时 DSH 才追加增量，
  // 于是任何一个会话的写入，其它会话下一步就能看到，且不重发上面的规则。
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: INDEX_SECTION,
      order: 900,
      interpolate: false,
      text(ac) {
        const session = ac && ac.session
        const cwd = session && session.header ? session.header.cwd : null
        if (!session || !cwd) return ''
        scope.rememberCwd(session.id, cwd)
        const dir = scope.dirForCwd(cwd)
        ensureMemoryDir(dir)
        return buildMemoryIndex(readIndex(dir))
      },
    }),
  )
}
