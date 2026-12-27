// dsh-jmemory 核心：文件型记忆存储的纯文件系统辅助函数。

import fs from 'node:fs'
import path from 'node:path'
import { MEMORY_FILE, MEMORY_TITLE } from './constants'

// -------------------------------------------------------------- 原子写入 ---
// 先写同目录临时文件再 rename：rename 是原子操作，读取者要么看到旧文件、要么看到
// 完整的新文件，不会读到写了一半的内容。
export function atomicWriteFile(filePath: string, text: string): void {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`,
  )
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, filePath)
}

// MEMORY.md 不存在时先建一个只有标题的索引：readIndex/updateIndex 总要有个文件可写，
// 而标题会随索引一起进模型上下文，告诉它这是一份记忆摘要。
export function ensureMemoryDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(path.join(dir, MEMORY_FILE))) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), `${MEMORY_TITLE}\n`)
  }
}

export function readIndex(dir: string): string {
  try {
    return fs.readFileSync(path.join(dir, MEMORY_FILE), 'utf8')
  } catch {
    return ''
  }
}
