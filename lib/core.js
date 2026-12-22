// dsh-jmemory core: pure filesystem helpers for the file-based memory store.
// No DSH imports here so this file can be unit-tested with plain Node.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const pkg = createRequire(import.meta.url)('../package.json')

/** Single source of truth for the plugin/package name: package.json's `name`. */
export const PLUGIN_NAME = pkg.name

export const MAX_INDEX_CHARS = 25000
export const MEMORY_TYPES = ['user', 'feedback', 'project', 'reference']
export const MEMORY_FILE = 'MEMORY.md'
export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function projectIdForPath(workspacePath) {
  const normalized = path.resolve(workspacePath)
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16)
  let base = path.basename(normalized).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (!base) base = 'workspace'
  return `${base.slice(0, 40)}-${hash}`
}

export function memoryDirFor(root, layout, workspacePath) {
  const rel = path.join('projects', projectIdForPath(workspacePath), 'memory')
  if (layout === 'workspace') return path.join(workspacePath, '.dsh', 'dsh-jmemory', rel)
  return path.join(root, rel)
}

export function settingsFile(root) {
  return path.join(root, 'settings.json')
}

export function readSettings(root) {
  try {
    const value = JSON.parse(fs.readFileSync(settingsFile(root), 'utf8'))
    return { layout: value && value.layout === 'workspace' ? 'workspace' : 'unified' }
  } catch {
    return { layout: 'unified' }
  }
}

export function writeSettings(root, patch) {
  const current = readSettings(root)
  const next = { ...current, ...patch }
  if (next.layout !== 'unified' && next.layout !== 'workspace') {
    throw new Error(`未知的 layout：${String(next.layout)}（只支持 unified | workspace）`)
  }
  fs.mkdirSync(root, { recursive: true })
  atomicWriteFile(settingsFile(root), JSON.stringify(next, null, 2) + '\n')
  return next
}

export function atomicWriteFile(filePath, text) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`,
  )
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, filePath)
}

export function ensureMemoryDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(path.join(dir, MEMORY_FILE))) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), '# Memory index\n\n')
  }
}

export function readIndex(dir) {
  try {
    return fs.readFileSync(path.join(dir, MEMORY_FILE), 'utf8')
  } catch {
    return ''
  }
}

export function stripQuotes(value) {
  const v = String(value).trim()
  if (v.length >= 2 && ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'"))) {
    return v.slice(1, -1)
  }
  return v
}

export function parseMemoryFile(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return { name: null, description: null, type: null, content: text }
  const front = m[1]
  let name = null
  let description = null
  let type = null
  for (const line of front.split(/\r?\n/)) {
    let mm
    if (name === null && (mm = /^\s*name\s*:\s*(.*\S)\s*$/.exec(line))) name = stripQuotes(mm[1])
    else if (description === null && (mm = /^\s*description\s*:\s*(.*\S)\s*$/.exec(line))) description = stripQuotes(mm[1])
    else if (type === null && (mm = /^\s*type\s*:\s*(.*\S)\s*$/.exec(line))) type = stripQuotes(mm[1])
  }
  return { name, description, type, content: m[2].replace(/^\r?\n/, '') }
}

export function renderIndexLine(name, description) {
  return `- [${name}](${name}.md) — ${description}`
}

export function readMemories(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const out = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name === MEMORY_FILE) continue
    let text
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

function updateIndex(indexText, line, file) {
  const lines = indexText.length ? indexText.split(/\r?\n/) : []
  const needle = `](${file})`
  let found = false
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle)) {
      lines[i] = line
      found = true
      break
    }
  }
  if (!found) {
    if (indexText.length && !indexText.endsWith('\n')) lines.push('')
    lines.push(line)
  }
  return lines.join('\n').replace(/\n{0,2}$/, '\n')
}

export function upsertMemory(dir, input) {
  const name = String((input && input.name) || '').trim()
  if (!NAME_PATTERN.test(name)) {
    throw new Error('name 必须是短小写-连字符-slug（只含 a-z0-9-，例如 pnpm-only）')
  }
  const description = String((input && input.description) || '').replace(/\s+/g, ' ').trim()
  if (!description) throw new Error('description 不能为空（一行摘要）')
  const type = String((input && input.type) || '').trim()
  if (!MEMORY_TYPES.includes(type)) {
    throw new Error(`type 必须是 ${MEMORY_TYPES.join(' | ')} 之一`)
  }
  const content = String((input && input.content) || '').trim()
  if (!content) throw new Error('content 不能为空')

  const file = `${name}.md`
  const nextIndex = updateIndex(readIndex(dir), renderIndexLine(name, description), file)
  const chars = [...nextIndex].length
  if (chars > MAX_INDEX_CHARS) {
    throw new Error(
      `MEMORY.md 将变成 ${chars} 字符，超过 ${MAX_INDEX_CHARS} 字符上限；写入失败，旧版本保留。` +
        '请先删掉过期的记忆条目，再重新保存。',
    )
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

export function deleteMemory(dir, name) {
  const slug = String(name || '').trim()
  if (!NAME_PATTERN.test(slug)) throw new Error('name 不是合法的记忆名')
  const file = `${slug}.md`
  const full = path.join(dir, file)
  if (fs.existsSync(full)) fs.unlinkSync(full)
  const indexText = readIndex(dir)
  const lines = indexText ? indexText.split(/\r?\n/) : []
  const kept = lines.filter((line) => !line.includes(`](${file})`))
  if (kept.length !== lines.length) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), kept.join('\n').replace(/\n{0,2}$/, '\n'))
  }
  return { name: slug, file }
}
