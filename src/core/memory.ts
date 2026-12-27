// dsh-jmemory 核心：记忆文件的解析、索引维护与增删。

import fs from 'node:fs'
import path from 'node:path'
import { MEMORY_FILE, MEMORY_TYPES, MAX_INDEX_CHARS, NAME_PATTERN } from './constants'
import { atomicWriteFile, ensureMemoryDir, readIndex } from './files'

/** 一条记忆的 frontmatter 解析结果；缺哪个字段就是 null。 */
export interface ParsedMemoryFile {
  name: string | null
  description: string | null
  type: string | null
  content: string
}

/** 目录里一条记忆的摘要（不含 frontmatter 之外的结构）。 */
export interface MemoryRecord {
  name: string
  description: string
  type: string
  file: string
  content: string
}

/** 写入一条记忆的入参：都来自工具参数 / 请求体，字段类型不可信，由本模块逐项校验。 */
export interface MemoryInput {
  readonly name?: unknown
  readonly description?: unknown
  readonly type?: unknown
  readonly content?: unknown
}

/** upsertMemory 的结果。 */
export interface SavedMemory {
  name: string
  description: string
  type: string
  file: string
}

/** deleteMemory 的结果。 */
export interface RemovedMemory {
  name: string
  file: string
}

// ------------------------------------------------------------ 记忆文件解析 ---
export function stripQuotes(value: unknown): string {
  const v = String(value).trim()
  if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) {
    return v.slice(1, -1)
  }
  return v
}

// 只解析 frontmatter 里的 name / description / type 三个顶层字段；不引 YAML 依赖，
// 手写正则对这个受控格式就够用。没有 frontmatter 就把整段当正文。
export function parseMemoryFile(text: string): ParsedMemoryFile {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return { name: null, description: null, type: null, content: text }
  const front = m[1] ?? ''
  let name: string | null = null
  let description: string | null = null
  let type: string | null = null
  for (const line of front.split(/\r?\n/)) {
    let mm: RegExpExecArray | null
    if (name === null && (mm = /^\s*name\s*:\s*(.*\S)\s*$/.exec(line))) name = stripQuotes(mm[1])
    else if (description === null && (mm = /^\s*description\s*:\s*(.*\S)\s*$/.exec(line))) description = stripQuotes(mm[1])
    else if (type === null && (mm = /^\s*type\s*:\s*(.*\S)\s*$/.exec(line))) type = stripQuotes(mm[1])
  }
  return { name, description, type, content: (m[2] ?? '').replace(/^\r?\n/, '') }
}

// 索引行直接写成给模型看的样子：`- [name] — 摘要`。链接语法保留，让模型一眼认出这是条目名；
// 不带文件名，索引内容可以原样进提示词，读取时不需要再加工。
export function renderIndexLine(name: string, description: string): string {
  return `- [${name}] — ${description}`
}

// 只收 .md 且跳过 MEMORY.md（索引不算记忆）；frontmatter 缺 name 时退回文件名；
// 按文件名排序保证列表顺序稳定。
export function readMemories(dir: string): MemoryRecord[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out: MemoryRecord[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name === MEMORY_FILE) continue
    let text: string
    try {
      text = fs.readFileSync(path.join(dir, entry.name), 'utf8')
    } catch {
      continue
    }
    const p = parseMemoryFile(text)
    out.push({
      name: p.name || entry.name.slice(0, -3),
      description: p.description || '',
      type: p.type || '',
      file: entry.name,
      content: p.content.trim(),
    })
  }
  out.sort((a, b) => a.file.localeCompare(b.file))
  return out
}

// 按 name 读一条记忆。复用 readMemories：目录很小，没必要为单条再写一遍解析；
// name 先按合法 slug 校验，非法或找不到都抛错（工具层直接把它变成工具错误）。
export function readMemory(dir: string, name: unknown): MemoryRecord {
  const slug = String(name || '').trim()
  if (!NAME_PATTERN.test(slug)) throw new Error('name 不是合法的记忆名')
  const found = readMemories(dir).find((memory) => memory.name === slug || memory.file === `${slug}.md`)
  if (found === undefined) throw new Error(`没有找到记忆 ${slug}`)
  return found
}

// 用行首的 `- [name]` 作为匹配键，命中就原地替换那一行，保证同名更新不会产生重复索引行；
// 找不到才追加。这样旧格式（`- [name](name.md) — …`）在下次保存时也会被就地升级成新格式。
function updateIndex(indexText: string, line: string, name: string): string {
  // 先去掉结尾换行再切行：否则 split 会留下一个空串，追加时就会在两条之间夹一个空行。
  const lines = indexText.length ? indexText.replace(/\n+$/, '').split(/\r?\n/) : []
  const needle = new RegExp(`^-\\s*\\[${name}\\]`)
  let found = false
  for (let i = 0; i < lines.length; i++) {
    if (needle.test(lines[i] ?? '')) {
      lines[i] = line
      found = true
      break
    }
  }
  if (!found) lines.push(line)
  return lines.length > 0 ? `${lines.join('\n')}\n` : ''
}

// ------------------------------------------------------------ 写入与删除 ---
// 先把新索引算出来、确认没超过上限才落盘：超限时抛错且旧文件保持原样。
export function upsertMemory(dir: string, input: MemoryInput | null | undefined): SavedMemory {
  const name = String((input && input.name) || '').trim()
  if (!NAME_PATTERN.test(name)) {
    throw new Error('name 必须是短小写-连字符-slug（只含 a-z0-9-，例如 pnpm-only）')
  }
  const description = String((input && input.description) || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!description) throw new Error('description 不能为空（一行摘要）')
  const type = String((input && input.type) || '').trim()
  if (!MEMORY_TYPES.includes(type)) {
    throw new Error(`type 必须是 ${MEMORY_TYPES.join(' | ')} 之一`)
  }
  const content = String((input && input.content) || '').trim()
  if (!content) throw new Error('content 不能为空')

  const file = `${name}.md`
  const nextIndex = updateIndex(readIndex(dir), renderIndexLine(name, description), name)
  const chars = [...nextIndex].length
  if (chars > MAX_INDEX_CHARS) {
    throw new Error('记忆过长，请删除过期条目或合理精简摘要条目。')
  }

  const text = [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    'metadata:',
    `  type: ${type}`,
    '---',
    '',
    content,
    '',
  ].join('\n')

  ensureMemoryDir(dir)
  atomicWriteFile(path.join(dir, file), text)
  atomicWriteFile(path.join(dir, MEMORY_FILE), nextIndex)
  return { name, description, type, file }
}

// 只有索引里确实有这一行时才重写 MEMORY.md，避免无谓的写入。
export function deleteMemory(dir: string, name: unknown): RemovedMemory {
  const slug = String(name || '').trim()
  if (!NAME_PATTERN.test(slug)) throw new Error('name 不是合法的记忆名')
  const file = `${slug}.md`
  const full = path.join(dir, file)
  if (fs.existsSync(full)) fs.unlinkSync(full)
  const indexText = readIndex(dir)
  const lines = indexText ? indexText.split(/\r?\n/) : []
  const needle = new RegExp(`^-\\s*\\[${slug}\\]`)
  const kept = lines.filter((line) => !needle.test(line))
  if (kept.length !== lines.length) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), kept.join('\n').replace(/\n{0,2}$/, '\n'))
  }
  return { name: slug, file }
}
