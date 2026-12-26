// dsh-jmemory 核心：插件设置（layout）读写。

import fs from 'node:fs'
import path from 'node:path'
import { atomicWriteFile } from './files'

/** 记忆目录布局：unified 集中在 root 下，workspace 跟着各工作区自己的目录走。 */
export type MemoryLayout = 'unified' | 'workspace'

// ------------------------------------------------------------------ 设置 ---
export function settingsFile(root: string): string {
  return path.join(root, 'settings.json')
}

// 读不到设置或 JSON 坏了都退回 unified 默认值：设置文件损坏不该让插件不可用。
export function readSettings(root: string): { layout: MemoryLayout } {
  try {
    const value = JSON.parse(fs.readFileSync(settingsFile(root), 'utf8'))
    return { layout: value && value.layout === 'workspace' ? 'workspace' : 'unified' }
  } catch {
    return { layout: 'unified' }
  }
}

export function writeSettings(root: string, patch: { layout?: string }): { layout: string } {
  const current = readSettings(root)
  const next = { ...current, ...patch }
  if (next.layout !== 'unified' && next.layout !== 'workspace') {
    throw new Error(`未知的 layout：${String(next.layout)}（只支持 unified | workspace）`)
  }
  fs.mkdirSync(root, { recursive: true })
  atomicWriteFile(settingsFile(root), JSON.stringify(next, null, 2) + '\n')
  return next
}
