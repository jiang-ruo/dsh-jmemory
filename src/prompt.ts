// dsh-jmemory 宿主端：注入 system prompt 的两段记忆区块（静态规则 + 动态索引）。

import type { Context } from '@deepseek-ai/cordis'
import { MAX_INDEX_CHARS, PLUGIN_NAME } from './core/constants'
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
export const MEMORY_RULES = `# 记忆

你在当前工作区的记忆目录里拥有基于文件的持久记忆（目录路径见下面的「当前 MEMORY.md」）。每条记忆是一个只承载一个事实的 Markdown 文件；\`MEMORY.md\` 是索引（每次会话加载到上下文）。

## 记忆文件格式

\`\`\`markdown
---
name: <短小写-连字符-slug>
description: <一行摘要——用于召回时判断相关性>
metadata:
  type: user | feedback | project | reference
---

<事实内容；feedback / project 类型的记忆，需在其后附上 **Why:**（为什么）和 **How to apply:**（如何应用）两行。用 [[name]] 链接相关记忆。>
\`\`\`

在正文中用 \`[[name]]\` 链接相关记忆；name 是对应记忆的 name slug。可以大量使用——没有对应文件也没关系。

类型：\`user\`——用户是谁（角色、专业水平、偏好）；\`feedback\`——用户对工作方式的指引/纠正/确认（要写明原因）；\`project\`——进行中的工作、目标或无法从代码/git 历史推导出的约束（相对日期换绝对日期）；\`reference\`——外部资源指针（URL、仪表盘、工单）。

## 怎么保存（只用 memory_save）

用 \`memory_save\` 工具保存（不要用 write / edit / apply_patch 改记忆文件）：\`memory_save({ name, description, type, content })\` —— name 已存在则更新，否则新建。
- 保存前先检查是否已有覆盖该内容的文件：更新既有文件，不要创建重复项。
- 发现记忆有误：用 \`memory_delete({ name })\` 删掉。
- 仓库中已有记录的内容（代码结构、历史修复、git 历史、CLAUDE.md）不要保存；只与当前对话相关的内容也不要保存。
- \`MEMORY.md\` 是索引：每条记忆一行，不要把正文写进索引。
- 整个 MEMORY.md 不超过 ${MAX_INDEX_CHARS} 字符；memory_save 超限会失败并报错——先删过期条目再存。`

// 动态索引段：目录 + 当前 MEMORY.md。索引超限时附警告——模型看到才会先去删过期条目，
// 而不是反复保存失败。
export function buildMemoryIndex(dir: string, indexText: string): string {
  const shown = indexText.trim() || '(空)'
  const length = [...indexText].length
  const warn =
    length > MAX_INDEX_CHARS
      ? `\n\n!! MEMORY.md 当前 ${length} 字符，超过 ${MAX_INDEX_CHARS} 字符上限：memory_save 会失败并报错。请先删掉过期条目。`
      : ''

  return `## 当前 MEMORY.md

记忆目录：\`${dir}\`

${shown}${warn}`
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
        return buildMemoryIndex(dir, readIndex(dir))
      },
    }),
  )
}
