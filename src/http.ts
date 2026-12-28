// dsh-jmemory 宿主端：客户端半部读取的小型 HTTP API。

import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { Workspace } from '@deepseek-ai/dsh-workspace'
import { PLUGIN_NAME } from './core/constants'
import { ensureMemoryDir } from './core/files'
import { deleteMemory, readMemories, upsertMemory } from './core/memory'
import { memoryDirFor, projectIdForPath } from './core/paths'
import { writeSettings } from './core/settings'
import { openFolderInOS } from './open-folder'
import type { WorkspaceScope } from './workspace'

const API_PREFIX = `/${PLUGIN_NAME}/api`

/** 请求体按线协议声明的字段；值来自 JSON.parse，没取到的字段一律忽略。 */
interface ApiBody {
  workspaceId?: string
  sessionId?: string
  name?: string
  description?: string
  type?: string
  content?: string
  layout?: string
}

// --------------------------------------------------------------- HTTP 接口 ---
// 注意：webServer 的 WebResource 路由只响应 GET/HEAD（其它方法在匹配前就以 405
// 拒绝），所以这些 API 走 WebRoute handler，自己读 Node 的 IncomingMessage
// 请求体并直接写 ServerResponse。
// 记忆状态随写入变化，禁止客户端缓存。
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

function sendJson(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, JSON_HEADERS)
  res.end(JSON.stringify(value))
}

// WebRoute 只给 Node 原始的 IncomingMessage，这里自己把请求体读完再解析。
async function readJsonBody(req: IncomingMessage): Promise<ApiBody> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? (JSON.parse(text) as ApiBody) : {}
}

// ------------------------------------------------------------ 状态与查询 ---
function state(scope: WorkspaceScope) {
  const layout = scope.layout()
  // 记忆目录按工作区的主目录算；环境读不到的工作区（注册表不一致）先跳过。
  const workspaces = scope.all().flatMap((w) => {
    const dir = scope.directoryOf(w)
    if (dir === null) return []
    return [{
      id: w.id,
      title: w.title,
      path: dir,
      projectId: projectIdForPath(dir),
      count: readMemories(memoryDirFor(scope.root, layout, dir)).length,
    }]
  })
  return { layout, root: scope.root, workspaces }
}

function itemsForWorkspace(scope: WorkspaceScope, w: Workspace) {
  const layout = scope.layout()
  const workspaceDir = scope.directoryOf(w)
  if (workspaceDir === null) return []
  const dir = memoryDirFor(scope.root, layout, workspaceDir)
  return readMemories(dir).map((m) => ({
    ...m,
    workspaceId: w.id,
    workspaceTitle: w.title,
    projectId: projectIdForPath(workspaceDir),
  }))
}

function memoriesFor(scope: WorkspaceScope, searchParams: URLSearchParams) {
  const layout = scope.layout()
  const workspaceId = searchParams.get('workspaceId')
  const sessionId = searchParams.get('sessionId')
  if (workspaceId) {
    const w = scope.findById(workspaceId)
    if (!w) return { layout, workspace: null, items: [] }
    return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(scope, w) }
  }
  // 该会话没有对应工作区时，退回 systemPrompt 阶段缓存下来的 cwd 查找。
  if (sessionId) {
    const w = scope.findBySession(sessionId)
    if (w) return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(scope, w) }
    const cwd = scope.cwdForSession(sessionId)
    if (cwd) {
      const dir = memoryDirFor(scope.root, layout, cwd)
      return {
        layout,
        workspace: { id: null, title: path.basename(cwd), path: cwd },
        items: readMemories(dir).map((m) => ({ ...m, workspaceId: null, workspaceTitle: path.basename(cwd) })),
      }
    }
    return { layout, workspace: null, items: [] }
  }
  const items = scope.all().flatMap((w) => itemsForWorkspace(scope, w))
  return { layout, workspace: null, items }
}

// 按请求体里的 workspaceId / sessionId 定位写入目录；两者都定位不到就抛错，不能凭空造目录。
function dirForSaveBody(scope: WorkspaceScope, body: ApiBody): string {
  const layout = scope.layout()
  if (body && body.workspaceId) {
    const w = scope.findById(body.workspaceId)
    const dir = w ? scope.directoryOf(w) : null
    if (dir) return memoryDirFor(scope.root, layout, dir)
  }
  if (body && body.sessionId) {
    const cwd = scope.cwdForSession(body.sessionId)
    if (cwd) return memoryDirFor(scope.root, layout, cwd)
  }
  throw new Error('找不到对应的工作区，无法写入记忆')
}

// 路由分发：GET /state、GET /memories，POST /save、/delete、/layout、/open。
// 顶层 try/catch 兜住所有异常，统一转成 400 的 JSON 错误（客户端只读 JSON）。
async function handleRequest(scope: WorkspaceScope, req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url as string, 'http://localhost')
    const sub = url.pathname.slice(API_PREFIX.length) || '/'
    if (req.method === 'GET' && sub === '/state') return sendJson(res, state(scope))
    if (req.method === 'GET' && sub === '/memories') return sendJson(res, memoriesFor(scope, url.searchParams))
    if (req.method === 'POST' && sub === '/save') {
      const body = await readJsonBody(req)
      const dir = dirForSaveBody(scope, body)
      const saved = upsertMemory(dir, body)
      return sendJson(res, { ok: true, saved })
    }
    if (req.method === 'POST' && sub === '/delete') {
      const body = await readJsonBody(req)
      const dir = dirForSaveBody(scope, body)
      const removed = deleteMemory(dir, body && body.name)
      return sendJson(res, { ok: true, removed })
    }
    if (req.method === 'POST' && sub === '/layout') {
      const body = await readJsonBody(req)
      writeSettings(scope.root, { layout: body && body.layout })
      return sendJson(res, { ok: true, ...state(scope) })
    }
    if (req.method === 'POST' && sub === '/open') {
      const body = await readJsonBody(req)
      const layout = scope.layout()
      let dir: string
      if (body && body.workspaceId) {
        const w = scope.findById(body.workspaceId)
        if (!w) throw new Error('找不到对应的工作区')
        const workspaceDir = scope.directoryOf(w)
        if (!workspaceDir) throw new Error('读不到该工作区的目录')
        dir = memoryDirFor(scope.root, layout, workspaceDir)
      } else if (body && body.sessionId) {
        const cwd = scope.cwdForSession(body.sessionId)
        if (!cwd) throw new Error('找不到当前工作区')
        dir = memoryDirFor(scope.root, layout, cwd)
      } else {
        throw new Error('缺少 workspaceId 或 sessionId')
      }
      ensureMemoryDir(dir)
      openFolderInOS(dir)
      return sendJson(res, { ok: true, path: dir })
    }
    return sendJson(res, { error: 'not found' }, 404)
  } catch (error) {
    return sendJson(res, { error: error instanceof Error ? error.message : String(error) }, 400)
  }
}

export function registerApi(ctx: Context, scope: WorkspaceScope): void {
  const route: WebRoute = {
    kind: 'prefix',
    path: API_PREFIX,
    auth: 'required',
    handler: (req, res) => handleRequest(scope, req, res),
  }
  ctx.effect(() => ctx.webServer.register(route))
}
