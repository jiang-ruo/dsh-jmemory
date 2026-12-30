// dsh-jmemory 核心：记忆文件的解析、索引维护与增删。

import fs from 'node:fs'
import path from 'node:path'
import { MEMORY_FILE, MEMORY_TYPES, MAX_INDEX_CHARS, MAX_MEMORY_CHARS, NAME_PATTERN } from './constants'
import { atomicWriteFile, ensureMemoryDir, readIndex } from './files'

/** 一条记忆的 frontmatter 解析结果；缺哪个字段就是 null。 */
export interface ParsedMemoryFile {
  name: string | null
  type: string | null
  content: string
}

/** 目录里一条记忆：摘要与时间来自 MEMORY.md 那一行，类型与正文来自记忆文件。 */
export interface MemoryRecord {
  name: string
  description: string
  type: string
  file: string
  content: string
  /** 最后更新时间（`YYYY-MM-DD HH:mm`，本机本地时间）；索引行里没有时为空串。 */
  updated: string
}

/** MEMORY.md 里一行索引解析出的字段。 */
export interface IndexEntry {
  name: string
  updated: string
  description: string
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
  /** 这次写入记下的最后更新时间；内容没变时是原有的时间。 */
  updated: string
  /** 这次调用是否真的改了东西（摘要 / 类型 / 正文任一变化）。 */
  changed: boolean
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

// 只解析 frontmatter 里的 name / type 两个顶层字段；不引 YAML 依赖，
// 手写正则对这个受控格式就够用。没有 frontmatter 就把整段当正文。
// 摘要不存在文件里：它只存在于 MEMORY.md 那一行。
export function parseMemoryFile(text: string): ParsedMemoryFile {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return { name: null, type: null, content: text }
  const front = m[1] ?? ''
  let name: string | null = null
  let type: string | null = null
  for (const line of front.split(/\r?\n/)) {
    let mm: RegExpExecArray | null
    if (name === null && (mm = /^\s*name\s*:\s*(.*\S)\s*$/.exec(line))) name = stripQuotes(mm[1])
    else if (type === null && (mm = /^\s*type\s*:\s*(.*\S)\s*$/.exec(line))) type = stripQuotes(mm[1])
  }
  return { name, type, content: (m[2] ?? '').replace(/^\r?\n/, '') }
}

// 记忆行里的时间只用来让人和模型看出「这条有多新」，精确到分钟，本机本地时间。
export function formatTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// 索引行直接写成给模型看的样子：`- [name][2026-12-28 12:30] — 摘要`。链接语法保留，
// 让模型一眼认出这是条目名；不带文件名，索引内容可以原样进提示词，读取时不需要再加工。
// 时间让「正文改了、摘要没改」也能体现为索引文本变化，其它会话才会收到更新。
export function renderIndexLine(name: string, updated: string, description: string): string {
  return `- [${name}][${updated}] — ${description}`
}

// 反向解析索引行：方括号里的时间、破折号后的摘要都可能缺失。行首不是 `- [name]` 的
// （标题、空行）返回 null。
export function parseIndexLine(line: string): IndexEntry | null {
  const m = /^-\s*\[([^\]]+)\](?:\[([^\]]*)\])?\s*(?:—\s*(.*))?$/.exec(line.trim())
  if (!m) return null
  return { name: (m[1] ?? '').trim(), updated: (m[2] ?? '').trim(), description: (m[3] ?? '').trim() }
}

// 顺序与摘要都来自 MEMORY.md：列表顺序就是索引行的顺序（写入时置顶，最新在上），文件里
// 只读类型与正文。索引里没有对应行的记忆文件排在最后、摘要与时间留空，不让它从界面上消失。
export function readMemories(dir: string): MemoryRecord[] {
  const files = new Map<string, MemoryRecord>()
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    entries = []
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name === MEMORY_FILE) continue
    let text: string
    try {
      text = fs.readFileSync(path.join(dir, entry.name), 'utf8')
    } catch {
      continue
    }
    const p = parseMemoryFile(text)
    const name = p.name || entry.name.slice(0, -3)
    files.set(name, {
      name,
      description: '',
      type: p.type || '',
      file: entry.name,
      content: p.content.trim(),
      updated: '',
    })
  }
  const out: MemoryRecord[] = []
  for (const line of readIndex(dir).split(/\r?\n/)) {
    const entry = parseIndexLine(line)
    if (entry === null) continue
    const record = files.get(entry.name)
    if (record === undefined) continue
    files.delete(entry.name)
    out.push({ ...record, description: entry.description, updated: entry.updated })
  }
  for (const record of [...files.values()].sort((a, b) => a.file.localeCompare(b.file))) out.push(record)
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

// 用行首的 `- [name]` 作为匹配键，命中的行整行丢弃后重新插到标题下的第一条：MEMORY.md 的
// 行序就是展示顺序，最新动过的那条在最上面。旧格式行（带文件名、或方括号里是 `vN`）在这里
// 被整行覆盖，不写迁移代码。
function updateIndex(indexText: string, line: string, name: string): string {
  // 先去掉结尾换行再切行：否则 split 会留下一个空串，拼回来就会在末尾多一个空行。
  const lines = indexText.length ? indexText.replace(/\n+$/, '').split(/\r?\n/) : []
  const needle = new RegExp(`^-\\s*\\[${name}\\]`)
  // 头部是开头的标题行（`# 记忆摘要`）。空行不算内容，重新拼时统一补一个。
  const head: string[] = []
  let i = 0
  while (i < lines.length && (/^#/.test(lines[i] ?? '') || (lines[i] ?? '').trim() === '')) {
    if ((lines[i] ?? '').trim() !== '') head.push(lines[i] as string)
    i++
  }
  const body = lines.slice(i).filter((existing) => !needle.test(existing))
  const next = head.length > 0 ? [...head, '', line, ...body] : [line, ...body]
  return `${next.join('\n')}\n`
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
  if ([...content].length > MAX_MEMORY_CHARS) {
    throw new Error(`单条记忆不超过 ${MAX_MEMORY_CHARS} 字符；内容太多请拆成多条记忆，或精简到只保留不显而易见的部分。`)
  }

  const file = `${name}.md`
  const previous = readMemories(dir).find((memory) => memory.name === name)
  // 正文、摘要、类型三者都没变就不动时间、也不重写文件：否则每次重复保存都会让所有会话
  // 收到一次「其实没变」的索引更新。
  const bodyChanged = previous === undefined || previous.content !== content
  const descriptionChanged = previous === undefined || previous.description !== description
  const typeChanged = previous === undefined || previous.type !== type
  const changed = bodyChanged || descriptionChanged || typeChanged

  if (previous !== undefined && !changed) {
    return { name, updated: previous.updated, changed: false }
  }

  const updated = formatTime()
  const nextIndex = updateIndex(readIndex(dir), renderIndexLine(name, updated, description), name)
  if ([...nextIndex].length > MAX_INDEX_CHARS) {
    throw new Error('记忆过长，请删除过期条目或合理精简摘要条目。')
  }

  const text = [
    '---',
    `name: ${name}`,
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
  return { name, updated, changed }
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
