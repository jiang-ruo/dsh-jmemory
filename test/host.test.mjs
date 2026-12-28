// src/index.js 宿主插件（apply）的测试：用假的 ctx 记录注册结果，直接调用工具和
// HTTP 路由的处理函数，覆盖 system prompt 区块、两个记忆工具和 HTTP API。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { apply } from '../src/index.ts'
import { PLUGIN_NAME } from '../src/core/constants.ts'
import { memoryDirFor } from '../src/core/paths.ts'
import { writeSettings } from '../src/core/settings.ts'
import { readIndex } from '../src/core/files.ts'
import { readMemories } from '../src/core/memory.ts'

// 最小化的宿主 ctx 假对象：把注册的 section / tool / route 记到 rec 里供断言。
// effect 直接同步执行回调，模拟真实宿主注册副作用。
function harness(cwd) {
  const rec = { sections: [], tools: [], route: null }
  const ctx = {
    effect(callback) {
      return callback()
    },
    systemPrompt: {
      section(definition) {
        rec.sections.push(definition)
        return () => {}
      },
    },
    tools: {
      register(definition) {
        rec.tools.push(definition)
        return () => {}
      },
    },
    workspaceRegistry: {
      list() {
        return [{ id: 'w1', title: 'Workspace', defaultEnvironmentId: 'e1', sessionIds: ['s1'] }]
      },
      environments: {
        mainDirectory(id) {
          if (id !== 'e1') throw new Error('unknown environment')
          return cwd
        },
      },
    },
    webServer: {
      register(route) {
        rec.route = route
        return () => {}
      },
    },
  }
  return { ctx, rec }
}

// 用假 req（把 body 包成 Readable 流）和假 res 调路由 handler，解析成 { status, json }。
function callRoute(route, url, method = 'GET', body) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
    req.method = method
    req.url = url
    const res = {
      statusCode: 200,
      headers: {},
      chunks: [],
      writeHead(status, headers) {
        this.statusCode = status
        this.headers = headers || {}
        return this
      },
      setHeader(name, value) {
        this.headers[name] = value
      },
      end(chunk) {
        if (chunk !== undefined) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
        const text = Buffer.concat(this.chunks).toString('utf8')
        resolve({ status: this.statusCode, json: text ? JSON.parse(text) : undefined })
      },
    }
    Promise.resolve(route.handler(req, res)).catch(reject)
  })
}

// ---- apply 注册与提示词区块 ----
test('apply registers two prompt sections, two tools, one http route', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })

  // 规则与索引拆成两段：规则是常量字符串（每步都不变），索引是函数（随记忆变化）。
  assert.equal(rec.sections.length, 2)
  const rules = rec.sections.find((s) => s.name === `${PLUGIN_NAME}:rules`)
  const index = rec.sections.find((s) => s.name === `${PLUGIN_NAME}:index`)
  assert.ok(rules, 'rules section registered')
  assert.ok(index, 'index section registered')
  assert.equal(rules.interpolate, false)
  assert.equal(index.interpolate, false)
  assert.ok(rules.order < index.order, 'rules injected before the index')
  assert.equal(typeof rules.text, 'string', 'rules text is a constant string')
  assert.equal(typeof index.text, 'function', 'index text is evaluated per step')

  assert.deepEqual(rec.tools.map((t) => t.name).sort(), ['memory_delete', 'memory_read', 'memory_save'])
  assert.equal(rec.route.kind, 'prefix')
  assert.equal(rec.route.path, `/${PLUGIN_NAME}/api`)

  const indexText = index.text({ session: { id: 's1', header: { cwd } } })
  // 两段都不向模型暴露存储形态：目录、索引文件名、记忆文件名一律不出现。
  const cwdPattern = new RegExp(cwd.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
  assert.doesNotMatch(rules.text, cwdPattern)
  assert.doesNotMatch(indexText, cwdPattern)
  assert.doesNotMatch(indexText, /MEMORY\.md/)
  assert.doesNotMatch(indexText, /\.md\b/)
  // 空目录只给出占位，不描述结构。
  assert.match(indexText, /暂无记忆/)

  const prompt = rules.text + '\n\n' + indexText
  assert.match(prompt, /# 记忆/)
  assert.match(prompt, /memory_save/)
  assert.doesNotMatch(prompt, /MEMORY\.md/)
})

// ---- 记忆工具 ----
test('memory_save tool writes into the current workspace dir; memory_delete removes it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })

  const save = rec.tools.find((t) => t.name === 'memory_save')
  const del = rec.tools.find((t) => t.name === 'memory_delete')
  const exec = { agent: { id: 's1' } }

  const saved = await save.execute(
    { name: 'pnpm-only', description: '统一用 pnpm', type: 'project', content: '用 pnpm。' },
    exec,
  )
  assert.match(saved, /pnpm-only/)

  const dir = memoryDirFor(root, 'unified', cwd)
  assert.equal(readMemories(dir).length, 1)
  assert.match(readIndex(dir), /pnpm-only/)

  await del.execute({ name: 'pnpm-only' }, exec)
  assert.equal(readMemories(dir).length, 0)
})

// ---- memory_save：版本号与摘要提醒 ----
test('memory_save reports version, stale summary, and no-op saves', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })

  const save = rec.tools.find((t) => t.name === 'memory_save')
  const exec = { agent: { id: 's1' } }
  const body = { name: 'p', description: 'd1', type: 'project', content: 'c1' }

  assert.match(await save.execute(body, exec), /v1/)

  // 只改正文：版本 +1，并提醒摘要可能过时。
  const stale = await save.execute({ ...body, content: 'c2' }, exec)
  assert.match(stale, /v2/)
  assert.match(stale, /正文变了但摘要没变/)

  // 完全相同：不升版本，也不写入。
  const same = await save.execute({ ...body, content: 'c2' }, exec)
  assert.match(same, /没有变化/)
  assert.match(same, /v2/)
})

// ---- memory_read ----
test('memory_read returns the stored memory with its metadata; unknown name throws', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })

  const save = rec.tools.find((t) => t.name === 'memory_save')
  const read = rec.tools.find((t) => t.name === 'memory_read')
  const exec = { agent: { id: 's1' } }

  await save.execute(
    { name: 'pnpm-only', description: '统一用 pnpm', type: 'project', content: '用 pnpm。' },
    exec,
  )

  const text = await read.execute({ name: 'pnpm-only' }, exec)
  assert.match(text, /记忆 pnpm-only（project）/)
  assert.match(text, /摘要：统一用 pnpm/)
  assert.match(text, /用 pnpm。/)
  // 返回体不带文件名等存储信息。
  assert.doesNotMatch(text, /\.md/)

  await assert.rejects(() => read.execute({ name: 'missing-one' }, exec), /没有找到记忆 missing-one/)
  await assert.rejects(() => read.execute({ name: 'Not A Slug' }, exec), /name 不是合法的记忆名/)
})

// ---- HTTP API ----
test('http api: state, memories, save, layout', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })

  const BASE = 'http://localhost/' + PLUGIN_NAME + '/api'
  const state = (await callRoute(rec.route, BASE + '/state')).json
  assert.equal(state.layout, 'unified')
  assert.equal(state.workspaces.length, 1)

  const parsed = (await callRoute(rec.route, BASE + '/memories?sessionId=s1')).json
  assert.equal(parsed.workspace.id, 'w1')
  assert.equal(parsed.items.length, 0)

  const saved = (await callRoute(rec.route, BASE + '/save', 'POST', { workspaceId: 'w1', name: 'x', description: 'd', type: 'user', content: 'c' })).json
  assert.equal(saved.ok, true)

  const after = (await callRoute(rec.route, BASE + '/memories')).json
  assert.equal(after.items.length, 1)
  assert.equal(after.items[0].name, 'x')

  const layout = (await callRoute(rec.route, BASE + '/layout', 'POST', { layout: 'workspace' })).json
  assert.equal(layout.layout, 'workspace')

  const parsed2 = (await callRoute(rec.route, BASE + '/memories?sessionId=s1')).json
  assert.equal(parsed2.workspace.id, 'w1')

  const badOpen = await callRoute(rec.route, BASE + '/open', 'POST', {})
  assert.equal(badOpen.status, 400)
})

// ---- 记忆按工作区归属 ----
test('a session in a subdirectory reads the workspace memory', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  const sub = path.join(cwd, 'packages', 'app')
  fs.mkdirSync(sub, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })

  const BASE = 'http://localhost/' + PLUGIN_NAME + '/api'
  await callRoute(rec.route, BASE + '/save', 'POST', { workspaceId: 'w1', name: 'x', description: 'd', type: 'user', content: 'c' })

  // 工作目录在子目录里，也读到同一个工作区的记忆。
  const index = rec.sections.find((s) => s.name === `${PLUGIN_NAME}:index`)
  assert.match(index.text({ session: { id: 's1', header: { cwd: sub } } }), /x/)

  const save = rec.tools.find((t) => t.name === 'memory_save')
  const exec = { agent: { id: 's1' } }
  await save.execute({ name: 'y', description: 'd2', type: 'user', content: 'c2' }, exec)

  // 两条都落在工作区主目录那一份记忆里。
  assert.deepEqual(readMemories(memoryDirFor(root, 'unified', cwd)).map((m) => m.name).sort(), ['x', 'y'])
  assert.equal(readMemories(memoryDirFor(root, 'unified', sub)).length, 0)
})
