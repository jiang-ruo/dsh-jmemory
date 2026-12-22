import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { apply } from '../index.js'
import { memoryDirFor, readMemories, readIndex, PLUGIN_NAME, writeSettings } from '../lib/core.js'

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
        return [{ id: 'w1', title: 'Workspace', path: cwd, sessionIds: ['s1'] }]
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

test('apply registers one section, two tools, one http route', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-jmemory-host-'))
  const cwd = path.join(root, 'ws')
  fs.mkdirSync(cwd, { recursive: true })
  const { ctx, rec } = harness(cwd)
  apply(ctx, { root })
  writeSettings(root, { layout: 'unified' })
  assert.equal(rec.sections.length, 1)
  assert.equal(rec.sections[0].name, PLUGIN_NAME)
  assert.equal(rec.sections[0].interpolate, false)
  assert.deepEqual(rec.tools.map((t) => t.name).sort(), ['memory_delete', 'memory_save'])
  assert.equal(rec.route.kind, 'prefix')
  assert.equal(rec.route.path, `/${PLUGIN_NAME}/api`)

  const prompt = rec.sections[0].text({ session: { id: 's1', header: { cwd } } })
  assert.match(prompt, /# 记忆/)
  assert.match(prompt, /MEMORY\.md/)
  assert.match(prompt, /memory_save/)
})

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
