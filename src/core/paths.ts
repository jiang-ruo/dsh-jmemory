// dsh-jmemory 核心：工作区 → 记忆目录的路径映射。这里不 import 任何 DSH 模块，
// 所以可以用普通 Node 直接做单元测试。

import path from 'node:path'
import crypto from 'node:crypto'
import type { MemoryLayout } from './settings'

// -------------------------------------------------------------- 路径映射 ---
// 用「小写 slug + 路径 sha256 前 16 位」：slug 方便人辨认，哈希保证不同路径不会
// 撞名、同一路径始终得到同一个 id。
export function projectIdForPath(workspacePath: string): string {
  const normalized = path.resolve(workspacePath)
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16)
  let base = path
    .basename(normalized)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!base) base = 'workspace'
  return `${base.slice(0, 40)}-${hash}`
}

// 两种布局：unified 把记忆集中在 root 下；workspace 把记忆放在各工作区自己的
// .dsh/dsh-jmemory 目录里。
export function memoryDirFor(root: string, layout: MemoryLayout, workspacePath: string): string {
  const rel = path.join('projects', projectIdForPath(workspacePath), 'memory')
  if (layout === 'workspace') return path.join(workspacePath, '.dsh', 'dsh-jmemory', rel)
  return path.join(root, rel)
}
