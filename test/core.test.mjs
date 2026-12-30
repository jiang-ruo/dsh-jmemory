// src/core.js 的单元测试：每个用例在系统临时目录里真实读写，覆盖项目 id、路径映射、
// 设置的读写、记忆的增删改查以及 25000 字符的索引上限。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { PLUGIN_NAME, MAX_INDEX_CHARS } from '../src/core/constants.ts'
import { projectIdForPath, memoryDirFor } from '../src/core/paths.ts'
import { readSettings, writeSettings } from '../src/core/settings.ts'
import { ensureMemoryDir, readIndex } from '../src/core/files.ts'
import { readMemories, upsertMemory, deleteMemory } from '../src/core/memory.ts'

// 每个用例各自 mkdtemp 一个临时 root，互不影响。
function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-test-'))
}

// 索引行里的时间：`YYYY-MM-DD HH:mm`，本机本地时间。
const TIME = '\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}'

// ---- 基础：项目 id、常量、路径映射、设置 ----
test('projectIdForPath is stable and slug+hash shaped', () => {
  const p = 'E:\\work\\demo-workspace'
  const id = projectIdForPath(p)
  assert.equal(id, projectIdForPath(p))
  assert.match(id, /^[a-z0-9-]+-[0-9a-f]{16}$/)
})

test('PLUGIN_NAME is package.json name', () => {
  assert.equal(PLUGIN_NAME, 'dsh-jmemory')
})

test('memoryDirFor: unified vs workspace', () => {
  const root = tmpRoot()
  const cwd = path.join(root, 'my-workspace')
  assert.equal(memoryDirFor(root, 'unified', cwd), path.join(root, 'projects', projectIdForPath(cwd), 'memory'))
  assert.equal(
    memoryDirFor(root, 'workspace', cwd),
    path.join(cwd, '.dsh', 'dsh-jmemory', 'projects', projectIdForPath(cwd), 'memory'),
  )
})

test('settings: default unified, can switch to workspace, rejects junk', () => {
  const root = tmpRoot()
  assert.equal(readSettings(root).layout, 'unified')
  assert.equal(writeSettings(root, { layout: 'workspace' }).layout, 'workspace')
  assert.equal(readSettings(root).layout, 'workspace')
  assert.throws(() => writeSettings(root, { layout: 'nope' }))
})

// ---- 写入 / 读取 ----
test('upsert writes a slug file and a MEMORY.md line; readMemories reads it back', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  upsertMemory(dir, {
    name: 'pnpm-only',
    description: '这个项目统一用 pnpm 管理依赖',
    type: 'project',
    content: '安装、升级、移除依赖都用 pnpm。\n**Why:** 避免出现多份锁文件。\n**How to apply:** 涉及依赖的命令一律写成 pnpm。',
  })

  const text = fs.readFileSync(path.join(dir, 'pnpm-only.md'), 'utf8')
  assert.match(text, /^---\nname: pnpm-only\n/)
  assert.match(text, /metadata:\n  type: project/)
  // 摘要只活在索引行里，记忆文件不再写一份副本。
  assert.doesNotMatch(text, /description:/)

  assert.match(readIndex(dir), new RegExp(`- \\[pnpm-only\\]\\[${TIME}\\] — 这个项目统一用 pnpm 管理依赖`))

  const items = readMemories(dir)
  assert.equal(items.length, 1)
  assert.equal(items[0].name, 'pnpm-only')
  assert.equal(items[0].type, 'project')
  assert.equal(items[0].description, '这个项目统一用 pnpm 管理依赖')
  assert.match(items[0].updated, new RegExp(`^${TIME}$`))
  assert.match(items[0].content, /\*\*Why:\*\*/)
})

test('upsert with the same name updates in place (no duplicate index lines)', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  upsertMemory(dir, { name: 'a', description: 'one', type: 'user', content: 'first' })
  upsertMemory(dir, { name: 'a', description: 'two', type: 'user', content: 'second' })
  const lines = readIndex(dir).split('\n').filter((l) => l.includes('[a]'))
  assert.equal(lines.length, 1)
  assert.match(lines[0], new RegExp(`^- \\[a\\]\\[${TIME}\\] — two$`))
  assert.equal(readMemories(dir)[0].content, 'second')
})

// 旧版索引行带文件名（`- [a](a.md) — …`）：再保存一次就应就地升级成新格式，且不产生重复行。
test('legacy index line with filename is upgraded on save', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), '## 记忆摘要\n\n- [a](a.md) — old\n')
  upsertMemory(dir, { name: 'a', description: 'new', type: 'user', content: 'x' })
  assert.match(readIndex(dir).trim(), new RegExp(`^## 记忆摘要\\n\\n- \\[a\\]\\[${TIME}\\] — new$`))
})

// 连续保存不同记忆时，索引行之间不能夹空行；新写入的排在最上面，最新在上。
test('consecutive saves keep one entry per line, newest first', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  upsertMemory(dir, { name: 'a', description: 'one', type: 'user', content: 'x' })
  upsertMemory(dir, { name: 'b', description: 'two', type: 'user', content: 'y' })
  const lines = readIndex(dir).trim().split('\n')
  assert.equal(lines.length, 4)
  assert.match(lines[2], new RegExp(`^- \\[b\\]\\[${TIME}\\] — two$`))
  assert.match(lines[3], new RegExp(`^- \\[a\\]\\[${TIME}\\] — one$`))
  assert.deepEqual(readMemories(dir).map((m) => m.name), ['b', 'a'])
})

// 时间只在真的有变化时刷新；内容没变就原样保留旧时间，不重写文件。
test('updated only refreshes on real change; body-only change counts as a change', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  const first = upsertMemory(dir, { name: 'a', description: 'one', type: 'user', content: 'x' })
  assert.match(first.updated, new RegExp(`^${TIME}$`))
  assert.equal(first.changed, true)

  const repeat = upsertMemory(dir, { name: 'a', description: 'one', type: 'user', content: 'x' })
  assert.equal(repeat.updated, first.updated)
  assert.equal(repeat.changed, false)

  const bodyOnly = upsertMemory(dir, { name: 'a', description: 'one', type: 'user', content: 'y' })
  assert.equal(bodyOnly.changed, true)
  const lines = readIndex(dir).trim().split('\n').filter((l) => l.includes('[a]'))
  assert.equal(lines.length, 1)
  assert.match(lines[0], new RegExp(`^- \\[a\\]\\[${TIME}\\] — one$`))
  assert.equal(readMemories(dir)[0].content, 'y')
})

// 单条正文上限：超过 5000 字符直接拒绝，提示拆条。
test('content longer than 5000 chars is rejected', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  assert.throws(
    () => upsertMemory(dir, { name: 'big', description: 'd', type: 'user', content: 'x'.repeat(5001) }),
    /5000/,
  )
})

// ---- 校验与上限 ----
test('invalid name / type / empty fields are rejected', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  assert.throws(() => upsertMemory(dir, { name: 'Bad Name', description: 'd', type: 'user', content: 'c' }))
  assert.throws(() => upsertMemory(dir, { name: 'ok', description: 'd', type: 'nope', content: 'c' }))
  assert.throws(() => upsertMemory(dir, { name: 'ok', description: '', type: 'user', content: 'c' }))
})

test('over 25000 chars -> throws, old index is unchanged (no truncation)', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  // 造一个超过上限的索引，验证超限时抛错且旧索引原样保留（不截断）。
  const filler = ('- filler ' + 'x'.repeat(90) + '\n').repeat(260)
  assert.ok(filler.length > MAX_INDEX_CHARS)
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), filler)
  const before = readIndex(dir)
  assert.throws(() => upsertMemory(dir, { name: 'new-one', description: 'd', type: 'user', content: 'c' }), /记忆过长/)
  assert.equal(readIndex(dir), before)
})

// ---- 删除 ----
test('delete removes the file and its index line', () => {
  const dir = path.join(tmpRoot(), 'memory')
  ensureMemoryDir(dir)
  upsertMemory(dir, { name: 'x', description: 'd', type: 'user', content: 'c' })
  deleteMemory(dir, 'x')
  assert.equal(fs.existsSync(path.join(dir, 'x.md')), false)
  assert.equal(readIndex(dir).includes('[x]'), false)
  assert.equal(readMemories(dir).length, 0)
})
