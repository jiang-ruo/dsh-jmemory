// dsh-jmemory 宿主端（host）插件：注册 system prompt 记忆区块、memory_save /
// memory_delete 两个工具，以及客户端半部读取的小型 HTTP API。
//
// 记忆文件布局（同一套目录结构，只是根不同）：
//   unified（默认，统一管理）：  <root>/projects/<projectId>/memory/{MEMORY.md, <slug>.md}
//   workspace（各个工作区）：     <workspace>/.dsh/dsh-jmemory/projects/<projectId>/memory/{MEMORY.md, <slug>.md}

import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import {
  PLUGIN_NAME,
  MAX_INDEX_CHARS,
  projectIdForPath,
  memoryDirFor,
  readSettings,
  writeSettings,
  ensureMemoryDir,
  readIndex,
  readMemories,
  upsertMemory,
  deleteMemory,
} from './core.js'

export const name = PLUGIN_NAME
export const inject = ['systemPrompt', 'tools', 'workspaceRegistry', 'webServer']

// 未通过 config.root 指定时的默认数据根目录（用户主目录下的 .dsh/dsh-jmemory）。
const DEFAULT_ROOT = path.join(os.homedir(), '.dsh', PLUGIN_NAME)
const API_PREFIX = `/${PLUGIN_NAME}/api`

// 两个 section 的名字。静态规则排在索引之前（899 < 900），首次装配时顺序正确；
// 会话中途启用时两者作为同一条增量一起追加，相对顺序也保持不变。
const RULES_SECTION = `${PLUGIN_NAME}:rules`
const INDEX_SECTION = `${PLUGIN_NAME}:index`

// ------------------------------------------------------------------------ 辅助 ---
// 提示词拆成两段注入，按「会不会变」切分：
//   1) MEMORY_RULES —— 静态规则（格式约定 + 保存规则）。常量字符串，装配比较时永不变化，
//      整个会话只出现一次，记忆写入不会把它重新发一遍。
//   2) buildMemoryIndex —— 动态索引（目录 + 当前 MEMORY.md）。只有它随记忆变化，
//      DSH 也只把这一个 section 作为增量追加到历史里。
//
// 提示词正文就是下面两段模板字符串，改文案直接改它们。
// 注意：模板字符串里的反引号要写成 \`，Markdown 行内代码和 ``` 围栏都算。

// 静态规则段：不含目录、不含索引，只讲约定。
const MEMORY_RULES = `# 记忆

你在当前工作区的记忆目录里拥有基于文件的持久记忆（目录路径见下面的「当前 MEMORY.md」）。每条记忆是一个只承载一个事实的 Markdown 文件；\`MEMORY.md\` 是索引（每次会话加载到上下文）。

## 记忆文件格式

\`\`\`markdown
---
name: <短小写-连字符-slug>
description: <一行摘要——用于召回时判断相关性>
metadata:
  type: user | feedback | project | reference
---

<事实内容；feedback / project 类型的记忆，需在其后附上 **Why:**（为什么）和 **How to apply:**（如何应用）两行。用 [[name]] 链接相关记忆。>
\`\`\`

在正文中用 \`[[name]]\` 链接相关记忆；name 是对应记忆的 name slug。可以大量使用——没有对应文件也没关系。

类型：\`user\`——用户是谁（角色、专业水平、偏好）；\`feedback\`——用户对工作方式的指引/纠正/确认（要写明原因）；\`project\`——进行中的工作、目标或无法从代码/git 历史推导出的约束（相对日期换绝对日期）；\`reference\`——外部资源指针（URL、仪表盘、工单）。

## 怎么保存（只用 memory_save）

用 \`memory_save\` 工具保存（不要用 write / edit / apply_patch 改记忆文件）：\`memory_save({ name, description, type, content })\` —— name 已存在则更新，否则新建。
- 保存前先检查是否已有覆盖该内容的文件：更新既有文件，不要创建重复项。
- 发现记忆有误：用 \`memory_delete({ name })\` 删掉。
- 仓库中已有记录的内容（代码结构、历史修复、git 历史、CLAUDE.md）不要保存；只与当前对话相关的内容也不要保存。
- \`MEMORY.md\` 是索引：每条记忆一行，不要把正文写进索引。
- 整个 MEMORY.md 不超过 ${MAX_INDEX_CHARS} 字符；memory_save 超限会失败并报错——先删过期条目再存。`

// 动态索引段：目录 + 当前 MEMORY.md。索引超限时附警告——模型看到才会先去删过期条目，
// 而不是反复保存失败。
function buildMemoryIndex(dir, indexText) {
  const shown = indexText.trim() || '(空)'
  const length = [...indexText].length
  const warn =
    length > MAX_INDEX_CHARS
      ? `\n\n!! MEMORY.md 当前 ${length} 字符，超过 ${MAX_INDEX_CHARS} 字符上限：memory_save 会失败并报错。请先删掉过期条目。`
      : ''

  return `## 当前 MEMORY.md

记忆目录：\`${dir}\`

${shown}${warn}`
}

// 在系统文件管理器中打开记忆目录。用 detached + stdio: 'ignore' 并 unref 掉子进程：
// 打开窗口是即发即忘的，不能让子进程或管道拖住宿主进程；按平台选系统命令。
function openFolderInOS(dir) {
  const options = { detached: true, stdio: 'ignore' }
  const child =
    process.platform === 'win32'
      ? spawn('explorer.exe', [dir], options)
      : process.platform === 'darwin'
        ? spawn('open', [dir], options)
        : spawn('xdg-open', [dir], options)
  child.on('error', () => {})
  child.unref()
}

// 插件入口：注册 system prompt 记忆区块、memory_save / memory_delete 工具和 HTTP 路由。
export function apply(ctx, config = {}) {
  const root = config && config.root ? path.resolve(String(config.root)) : DEFAULT_ROOT
  // 会话 id → cwd 的兜底缓存：systemPrompt 回调里顺手记下，供 workspaceRegistry
  // 查不到该会话时仍能定位记忆目录。
  const cwdBySession = new Map()

  // workspaceRegistry 可能还没就绪或抛错；取不到就当作没有工作区，别让整个 prompt 失败。
  const allWorkspaces = () => {
    try {
      return ctx.workspaceRegistry.list()
    } catch {
      return []
    }
  }
  const findWorkspaceById = (id) => allWorkspaces().find((w) => String(w.id) === String(id))
  const findWorkspaceBySession = (sessionId) =>
    allWorkspaces().find((w) => Array.isArray(w.sessionIds) && w.sessionIds.map(String).includes(String(sessionId)))

  function cwdForSession(sessionId) {
    const ws = findWorkspaceBySession(sessionId)
    if (ws) return ws.path
    const cached = cwdBySession.get(String(sessionId))
    if (cached) return cached
    return null
  }

  function cwdForExecution(exec) {
    const id = exec && exec.agent && exec.agent.id
    if (!id) throw new Error('找不到当前会话，无法确定记忆目录')
    const cwd = cwdForSession(id)
    if (!cwd) throw new Error('找不到当前工作区路径，无法确定记忆目录')
    return cwd
  }

  // 每次现读 settings：界面切换 layout 后下一次调用立即生效，不必重启。
  function dirForCwd(cwd) {
    return memoryDirFor(root, readSettings(root).layout, cwd)
  }

  // ---------------------------------------------------------------- 提示词 ---
  // 静态规则：text 是常量字符串，装配比较时永远判定「没变」，全程只注入一次。
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: RULES_SECTION,
      order: 899,
      interpolate: false,
      text: MEMORY_RULES,
    }),
  )

  // 动态索引：每个模型步骤重新求值；只有它变化时 DSH 才追加增量，
  // 于是任何一个会话的写入，其它会话下一步就能看到，且不重发上面的规则。
  ctx.effect(() =>
    ctx.systemPrompt.section({
      name: INDEX_SECTION,
      order: 900,
      interpolate: false,
      text(ac) {
        const session = ac && ac.session
        const cwd = session && session.header ? session.header.cwd : null
        if (!session || !cwd) return ''
        cwdBySession.set(String(session.id), cwd)
        const dir = dirForCwd(cwd)
        ensureMemoryDir(dir)
        return buildMemoryIndex(dir, readIndex(dir))
      },
    }),
  )

  // ----------------------------------------------------------------- 工具 ---
  const textBlock = (value) => [
    { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) },
  ]

  ctx.effect(() => ctx.tools.register({
    name: 'memory_save',
    description:
      '保存或更新一条基于文件的持久记忆（写入当前工作区的 memory 目录并同步 MEMORY.md 索引）。' +
      'name 是短小写-连字符-slug，同名即更新；description 是一行摘要；type 是 user|feedback|project|reference；' +
      'content 是事实正文（feedback/project 附 **Why:** 与 **How to apply:** 行，可用 [[name]] 链接）。' +
      `整个 MEMORY.md 上限 ${MAX_INDEX_CHARS} 字符：超限会报错且不改动旧版本。`,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'description', 'type', 'content'],
      properties: {
        name: { type: 'string', description: '短小写-连字符-slug，例如 pnpm-only' },
        description: { type: 'string', description: '一行摘要，用于判断相关性' },
        type: { type: 'string', enum: ['user', 'feedback', 'project', 'reference'] },
        content: { type: 'string', description: '记忆正文' },
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textBlock(value),
    },
    async execute(args, exec) {
      const cwd = cwdForExecution(exec)
      const dir = dirForCwd(cwd)
      const saved = upsertMemory(dir, args || {})
      return `已保存记忆 ${saved.name}（${saved.type}）：${saved.file}`
    },
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'memory_delete',
    description: '删除一条基于文件的持久记忆：删除 <name>.md 并从 MEMORY.md 索引里移除对应行。不可撤销。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: { name: { type: 'string', description: '要删除的记忆 name' } },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => textBlock(value),
    },
    async execute(args, exec) {
      const cwd = cwdForExecution(exec)
      const dir = dirForCwd(cwd)
      const removed = deleteMemory(dir, args && args.name)
      return `已删除记忆 ${removed.name}。`
    },
  }))

  // --------------------------------------------------------------- HTTP 接口 ---
  // 注意：webServer 的 WebResource 路由只响应 GET/HEAD（其它方法在匹配前就以 405
  // 拒绝），所以这些 API 走 WebRoute handler，自己读 Node 的 IncomingMessage
  // 请求体并直接写 ServerResponse。
  // 记忆状态随写入变化，禁止客户端缓存。
  const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

  function sendJson(res, value, status = 200) {
    res.writeHead(status, JSON_HEADERS)
    res.end(JSON.stringify(value))
  }

  // WebRoute 只给 Node 原始的 IncomingMessage，这里自己把请求体读完再解析。
  async function readJsonBody(req) {
    const chunks = []
    for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
    const text = Buffer.concat(chunks).toString('utf8')
    return text ? JSON.parse(text) : {}
  }

  // ------------------------------------------------------------ 状态与查询 ---
  function state() {
    const layout = readSettings(root).layout
    const workspaces = allWorkspaces().map((w) => ({
      id: w.id,
      title: w.title,
      path: w.path,
      projectId: projectIdForPath(w.path),
      count: readMemories(memoryDirFor(root, layout, w.path)).length,
    }))
    return { layout, root, workspaces }
  }

  function itemsForWorkspace(w) {
    const layout = readSettings(root).layout
    const dir = memoryDirFor(root, layout, w.path)
    return readMemories(dir).map((m) => ({
      ...m,
      workspaceId: w.id,
      workspaceTitle: w.title,
      projectId: projectIdForPath(w.path),
    }))
  }

  function memoriesFor(searchParams) {
    const layout = readSettings(root).layout
    const workspaceId = searchParams.get('workspaceId')
    const sessionId = searchParams.get('sessionId')
    if (workspaceId) {
      const w = findWorkspaceById(workspaceId)
      if (!w) return { layout, workspace: null, items: [] }
      return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(w) }
    }
    // 该会话没有对应工作区时，退回 systemPrompt 阶段缓存下来的 cwd 查找。
    if (sessionId) {
      const w = findWorkspaceBySession(sessionId)
      if (w) return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(w) }
      const cwd = cwdBySession.get(String(sessionId))
      if (cwd) {
        const dir = memoryDirFor(root, layout, cwd)
        return {
          layout,
          workspace: { id: null, title: path.basename(cwd), path: cwd },
          items: readMemories(dir).map((m) => ({ ...m, workspaceId: null, workspaceTitle: path.basename(cwd) })),
        }
      }
      return { layout, workspace: null, items: [] }
    }
    const items = allWorkspaces().flatMap(itemsForWorkspace)
    return { layout, workspace: null, items }
  }

  // 按请求体里的 workspaceId / sessionId 定位写入目录；两者都定位不到就抛错，不能凭空造目录。
  function dirForSaveBody(body) {
    const layout = readSettings(root).layout
    if (body && body.workspaceId) {
      const w = findWorkspaceById(body.workspaceId)
      if (w) return memoryDirFor(root, layout, w.path)
    }
    if (body && body.sessionId) {
      const cwd = cwdForSession(body.sessionId)
      if (cwd) return memoryDirFor(root, layout, cwd)
    }
    throw new Error('找不到对应的工作区，无法写入记忆')
  }

  // 路由分发：GET /state、GET /memories，POST /save、/delete、/layout、/open。
  // 顶层 try/catch 兜住所有异常，统一转成 400 的 JSON 错误（客户端只读 JSON）。
  async function handleRequest(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost')
      const sub = url.pathname.slice(API_PREFIX.length) || '/'
      if (req.method === 'GET' && sub === '/state') return sendJson(res, state())
      if (req.method === 'GET' && sub === '/memories') return sendJson(res, memoriesFor(url.searchParams))
      if (req.method === 'POST' && sub === '/save') {
        const body = await readJsonBody(req)
        const dir = dirForSaveBody(body)
        const saved = upsertMemory(dir, body)
        return sendJson(res, { ok: true, saved })
      }
      if (req.method === 'POST' && sub === '/delete') {
        const body = await readJsonBody(req)
        const dir = dirForSaveBody(body)
        const removed = deleteMemory(dir, body && body.name)
        return sendJson(res, { ok: true, removed })
      }
      if (req.method === 'POST' && sub === '/layout') {
        const body = await readJsonBody(req)
        writeSettings(root, { layout: body && body.layout })
        return sendJson(res, { ok: true, ...state() })
      }
      if (req.method === 'POST' && sub === '/open') {
        const body = await readJsonBody(req)
        const layout = readSettings(root).layout
        let dir
        if (body && body.workspaceId) {
          const w = findWorkspaceById(body.workspaceId)
          if (!w) throw new Error('找不到对应的工作区')
          dir = memoryDirFor(root, layout, w.path)
        } else if (body && body.sessionId) {
          const cwd = cwdForSession(body.sessionId)
          if (!cwd) throw new Error('找不到当前工作区')
          dir = memoryDirFor(root, layout, cwd)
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

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    auth: 'required',
    handler: handleRequest,
  }))
}
