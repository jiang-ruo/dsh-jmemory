// dsh-jmemory host —— 由 build.mjs 从 src 构建生成，请勿直接编辑。

// src/index.js
import os from "node:os";
import path2 from "node:path";
import { spawn } from "node:child_process";

// src/core.js
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
var pkg = createRequire(import.meta.url)("../package.json");
var PLUGIN_NAME = pkg.name;
var MAX_INDEX_CHARS = 25e3;
var MEMORY_TYPES = ["user", "feedback", "project", "reference"];
var MEMORY_FILE = "MEMORY.md";
var NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function projectIdForPath(workspacePath) {
  const normalized = path.resolve(workspacePath);
  const hash = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
  let base = path.basename(normalized).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!base) base = "workspace";
  return `${base.slice(0, 40)}-${hash}`;
}
function memoryDirFor(root, layout, workspacePath) {
  const rel = path.join("projects", projectIdForPath(workspacePath), "memory");
  if (layout === "workspace") return path.join(workspacePath, ".dsh", "dsh-jmemory", rel);
  return path.join(root, rel);
}
function settingsFile(root) {
  return path.join(root, "settings.json");
}
function readSettings(root) {
  try {
    const value = JSON.parse(fs.readFileSync(settingsFile(root), "utf8"));
    return { layout: value && value.layout === "workspace" ? "workspace" : "unified" };
  } catch {
    return { layout: "unified" };
  }
}
function writeSettings(root, patch) {
  const current = readSettings(root);
  const next = { ...current, ...patch };
  if (next.layout !== "unified" && next.layout !== "workspace") {
    throw new Error(`未知的 layout：${String(next.layout)}（只支持 unified | workspace）`);
  }
  fs.mkdirSync(root, { recursive: true });
  atomicWriteFile(settingsFile(root), JSON.stringify(next, null, 2) + "\n");
  return next;
}
function atomicWriteFile(filePath, text) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
  );
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, filePath);
}
function ensureMemoryDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, MEMORY_FILE))) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), "# Memory index\n\n");
  }
}
function readIndex(dir) {
  try {
    return fs.readFileSync(path.join(dir, MEMORY_FILE), "utf8");
  } catch {
    return "";
  }
}
function stripQuotes(value) {
  const v = String(value).trim();
  if (v.length >= 2 && (v[0] === '"' && v[v.length - 1] === '"' || v[0] === "'" && v[v.length - 1] === "'")) {
    return v.slice(1, -1);
  }
  return v;
}
function parseMemoryFile(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { name: null, description: null, type: null, content: text };
  const front = m[1];
  let name2 = null;
  let description = null;
  let type = null;
  for (const line of front.split(/\r?\n/)) {
    let mm;
    if (name2 === null && (mm = /^\s*name\s*:\s*(.*\S)\s*$/.exec(line))) name2 = stripQuotes(mm[1]);
    else if (description === null && (mm = /^\s*description\s*:\s*(.*\S)\s*$/.exec(line))) description = stripQuotes(mm[1]);
    else if (type === null && (mm = /^\s*type\s*:\s*(.*\S)\s*$/.exec(line))) type = stripQuotes(mm[1]);
  }
  return { name: name2, description, type, content: m[2].replace(/^\r?\n/, "") };
}
function renderIndexLine(name2, description) {
  return `- [${name2}](${name2}.md) — ${description}`;
}
function readMemories(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name === MEMORY_FILE) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(dir, entry.name), "utf8");
    } catch {
      continue;
    }
    const p = parseMemoryFile(text);
    out.push({
      name: p.name || entry.name.slice(0, -3),
      description: p.description || "",
      type: p.type || "",
      file: entry.name,
      content: p.content.trim()
    });
  }
  out.sort((a, b) => a.file.localeCompare(b.file));
  return out;
}
function updateIndex(indexText, line, file) {
  const lines = indexText.length ? indexText.split(/\r?\n/) : [];
  const needle = `](${file})`;
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle)) {
      lines[i] = line;
      found = true;
      break;
    }
  }
  if (!found) {
    if (indexText.length && !indexText.endsWith("\n")) lines.push("");
    lines.push(line);
  }
  return lines.join("\n").replace(/\n{0,2}$/, "\n");
}
function upsertMemory(dir, input) {
  const name2 = String(input && input.name || "").trim();
  if (!NAME_PATTERN.test(name2)) {
    throw new Error("name 必须是短小写-连字符-slug（只含 a-z0-9-，例如 pnpm-only）");
  }
  const description = String(input && input.description || "").replace(/\s+/g, " ").trim();
  if (!description) throw new Error("description 不能为空（一行摘要）");
  const type = String(input && input.type || "").trim();
  if (!MEMORY_TYPES.includes(type)) {
    throw new Error(`type 必须是 ${MEMORY_TYPES.join(" | ")} 之一`);
  }
  const content = String(input && input.content || "").trim();
  if (!content) throw new Error("content 不能为空");
  const file = `${name2}.md`;
  const nextIndex = updateIndex(readIndex(dir), renderIndexLine(name2, description), file);
  const chars = [...nextIndex].length;
  if (chars > MAX_INDEX_CHARS) {
    throw new Error(
      `MEMORY.md 将变成 ${chars} 字符，超过 ${MAX_INDEX_CHARS} 字符上限；写入失败，旧版本保留。请先删掉过期的记忆条目，再重新保存。`
    );
  }
  const text = [
    "---",
    `name: ${name2}`,
    `description: ${description}`,
    "metadata:",
    `  type: ${type}`,
    "---",
    "",
    content,
    ""
  ].join("\n");
  ensureMemoryDir(dir);
  atomicWriteFile(path.join(dir, file), text);
  atomicWriteFile(path.join(dir, MEMORY_FILE), nextIndex);
  return { name: name2, description, type, file };
}
function deleteMemory(dir, name2) {
  const slug = String(name2 || "").trim();
  if (!NAME_PATTERN.test(slug)) throw new Error("name 不是合法的记忆名");
  const file = `${slug}.md`;
  const full = path.join(dir, file);
  if (fs.existsSync(full)) fs.unlinkSync(full);
  const indexText = readIndex(dir);
  const lines = indexText ? indexText.split(/\r?\n/) : [];
  const kept = lines.filter((line) => !line.includes(`](${file})`));
  if (kept.length !== lines.length) {
    atomicWriteFile(path.join(dir, MEMORY_FILE), kept.join("\n").replace(/\n{0,2}$/, "\n"));
  }
  return { name: slug, file };
}

// src/index.js
var name = PLUGIN_NAME;
var inject = ["systemPrompt", "tools", "workspaceRegistry", "webServer"];
var DEFAULT_ROOT = path2.join(os.homedir(), ".dsh", PLUGIN_NAME);
var API_PREFIX = `/${PLUGIN_NAME}/api`;
function buildMemoryPrompt(dir, indexText) {
  const shown = indexText.trim() || "(空)";
  const length = [...indexText].length;
  const warn = length > MAX_INDEX_CHARS ? `

!! MEMORY.md 当前 ${length} 字符，超过 ${MAX_INDEX_CHARS} 字符上限：memory_save 会失败并报错。请先删掉过期条目。` : "";
  return [
    "# 记忆",
    "",
    `你在 \`${dir}\` 拥有基于文件的持久记忆。每条记忆是一个只承载一个事实的 Markdown 文件；\`MEMORY.md\` 是索引（每次会话加载到上下文）。`,
    "",
    "## 记忆文件格式",
    "",
    "```markdown",
    "---",
    "name: <短小写-连字符-slug>",
    "description: <一行摘要——用于召回时判断相关性>",
    "metadata:",
    "  type: user | feedback | project | reference",
    "---",
    "",
    "<事实内容；feedback / project 类型的记忆，需在其后附上 **Why:**（为什么）和 **How to apply:**（如何应用）两行。用 [[name]] 链接相关记忆。>",
    "```",
    "",
    "在正文中用 `[[name]]` 链接相关记忆；name 是对应记忆的 name slug。可以大量使用——没有对应文件也没关系。",
    "",
    "类型：`user`——用户是谁（角色、专业水平、偏好）；`feedback`——用户对工作方式的指引/纠正/确认（要写明原因）；`project`——进行中的工作、目标或无法从代码/git 历史推导出的约束（相对日期换绝对日期）；`reference`——外部资源指针（URL、仪表盘、工单）。",
    "",
    "## 怎么保存（只用 memory_save）",
    "",
    "用 `memory_save` 工具保存（不要用 write / edit / apply_patch 改记忆文件）：`memory_save({ name, description, type, content })` —— name 已存在则更新，否则新建。",
    "- 保存前先检查是否已有覆盖该内容的文件：更新既有文件，不要创建重复项。",
    "- 发现记忆有误：用 `memory_delete({ name })` 删掉。",
    "- 仓库中已有记录的内容（代码结构、历史修复、git 历史、CLAUDE.md）不要保存；只与当前对话相关的内容也不要保存。",
    "- `MEMORY.md` 是索引：每条记忆一行，不要把正文写进索引。",
    `- 整个 MEMORY.md 不超过 ${MAX_INDEX_CHARS} 字符；memory_save 超限会失败并报错——先删过期条目再存。`,
    "",
    "## 当前 MEMORY.md",
    "",
    shown + warn
  ].join("\n");
}
function openFolderInOS(dir) {
  const options = { detached: true, stdio: "ignore" };
  const child = process.platform === "win32" ? spawn("explorer.exe", [dir], options) : process.platform === "darwin" ? spawn("open", [dir], options) : spawn("xdg-open", [dir], options);
  child.on("error", () => {
  });
  child.unref();
}
function apply(ctx, config = {}) {
  const root = config && config.root ? path2.resolve(String(config.root)) : DEFAULT_ROOT;
  const cwdBySession = /* @__PURE__ */ new Map();
  const allWorkspaces = () => {
    try {
      return ctx.workspaceRegistry.list();
    } catch {
      return [];
    }
  };
  const findWorkspaceById = (id) => allWorkspaces().find((w) => String(w.id) === String(id));
  const findWorkspaceBySession = (sessionId) => allWorkspaces().find((w) => Array.isArray(w.sessionIds) && w.sessionIds.map(String).includes(String(sessionId)));
  function cwdForSession(sessionId) {
    const ws = findWorkspaceBySession(sessionId);
    if (ws) return ws.path;
    const cached = cwdBySession.get(String(sessionId));
    if (cached) return cached;
    return null;
  }
  function cwdForExecution(exec) {
    const id = exec && exec.agent && exec.agent.id;
    if (!id) throw new Error("找不到当前会话，无法确定记忆目录");
    const cwd = cwdForSession(id);
    if (!cwd) throw new Error("找不到当前工作区路径，无法确定记忆目录");
    return cwd;
  }
  function dirForCwd(cwd) {
    return memoryDirFor(root, readSettings(root).layout, cwd);
  }
  ctx.effect(
    () => ctx.systemPrompt.section({
      name: PLUGIN_NAME,
      order: 900,
      interpolate: false,
      text(ac) {
        const session = ac && ac.session;
        const cwd = session && session.header ? session.header.cwd : null;
        if (!session || !cwd) return "";
        cwdBySession.set(String(session.id), cwd);
        const dir = dirForCwd(cwd);
        ensureMemoryDir(dir);
        return buildMemoryPrompt(dir, readIndex(dir));
      }
    })
  );
  const textBlock = (value) => [
    { type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }
  ];
  ctx.effect(() => ctx.tools.register({
    name: "memory_save",
    description: `保存或更新一条基于文件的持久记忆（写入当前工作区的 memory 目录并同步 MEMORY.md 索引）。name 是短小写-连字符-slug，同名即更新；description 是一行摘要；type 是 user|feedback|project|reference；content 是事实正文（feedback/project 附 **Why:** 与 **How to apply:** 行，可用 [[name]] 链接）。整个 MEMORY.md 上限 ${MAX_INDEX_CHARS} 字符：超限会报错且不改动旧版本。`,
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["name", "description", "type", "content"],
      properties: {
        name: { type: "string", description: "短小写-连字符-slug，例如 pnpm-only" },
        description: { type: "string", description: "一行摘要，用于判断相关性" },
        type: { type: "string", enum: ["user", "feedback", "project", "reference"] },
        content: { type: "string", description: "记忆正文" }
      }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => textBlock(value)
    },
    async execute(args, exec) {
      const cwd = cwdForExecution(exec);
      const dir = dirForCwd(cwd);
      const saved = upsertMemory(dir, args || {});
      return `已保存记忆 ${saved.name}（${saved.type}）：${saved.file}`;
    }
  }));
  ctx.effect(() => ctx.tools.register({
    name: "memory_delete",
    description: "删除一条基于文件的持久记忆：删除 <name>.md 并从 MEMORY.md 索引里移除对应行。不可撤销。",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: { name: { type: "string", description: "要删除的记忆 name" } }
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => textBlock(value)
    },
    async execute(args, exec) {
      const cwd = cwdForExecution(exec);
      const dir = dirForCwd(cwd);
      const removed = deleteMemory(dir, args && args.name);
      return `已删除记忆 ${removed.name}。`;
    }
  }));
  const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  function sendJson(res, value, status = 200) {
    res.writeHead(status, JSON_HEADERS);
    res.end(JSON.stringify(value));
  }
  async function readJsonBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    const text = Buffer.concat(chunks).toString("utf8");
    return text ? JSON.parse(text) : {};
  }
  function state() {
    const layout = readSettings(root).layout;
    const workspaces = allWorkspaces().map((w) => ({
      id: w.id,
      title: w.title,
      path: w.path,
      projectId: projectIdForPath(w.path),
      count: readMemories(memoryDirFor(root, layout, w.path)).length
    }));
    return { layout, root, workspaces };
  }
  function itemsForWorkspace(w) {
    const layout = readSettings(root).layout;
    const dir = memoryDirFor(root, layout, w.path);
    return readMemories(dir).map((m) => ({
      ...m,
      workspaceId: w.id,
      workspaceTitle: w.title,
      projectId: projectIdForPath(w.path)
    }));
  }
  function memoriesFor(searchParams) {
    const layout = readSettings(root).layout;
    const workspaceId = searchParams.get("workspaceId");
    const sessionId = searchParams.get("sessionId");
    if (workspaceId) {
      const w = findWorkspaceById(workspaceId);
      if (!w) return { layout, workspace: null, items: [] };
      return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(w) };
    }
    if (sessionId) {
      const w = findWorkspaceBySession(sessionId);
      if (w) return { layout, workspace: { id: w.id, title: w.title }, items: itemsForWorkspace(w) };
      const cwd = cwdBySession.get(String(sessionId));
      if (cwd) {
        const dir = memoryDirFor(root, layout, cwd);
        return {
          layout,
          workspace: { id: null, title: path2.basename(cwd), path: cwd },
          items: readMemories(dir).map((m) => ({ ...m, workspaceId: null, workspaceTitle: path2.basename(cwd) }))
        };
      }
      return { layout, workspace: null, items: [] };
    }
    const items = allWorkspaces().flatMap(itemsForWorkspace);
    return { layout, workspace: null, items };
  }
  function dirForSaveBody(body) {
    const layout = readSettings(root).layout;
    if (body && body.workspaceId) {
      const w = findWorkspaceById(body.workspaceId);
      if (w) return memoryDirFor(root, layout, w.path);
    }
    if (body && body.sessionId) {
      const cwd = cwdForSession(body.sessionId);
      if (cwd) return memoryDirFor(root, layout, cwd);
    }
    throw new Error("找不到对应的工作区，无法写入记忆");
  }
  async function handleRequest(req, res) {
    try {
      const url = new URL(req.url, "http://localhost");
      const sub = url.pathname.slice(API_PREFIX.length) || "/";
      if (req.method === "GET" && sub === "/state") return sendJson(res, state());
      if (req.method === "GET" && sub === "/memories") return sendJson(res, memoriesFor(url.searchParams));
      if (req.method === "POST" && sub === "/save") {
        const body = await readJsonBody(req);
        const dir = dirForSaveBody(body);
        const saved = upsertMemory(dir, body);
        return sendJson(res, { ok: true, saved });
      }
      if (req.method === "POST" && sub === "/delete") {
        const body = await readJsonBody(req);
        const dir = dirForSaveBody(body);
        const removed = deleteMemory(dir, body && body.name);
        return sendJson(res, { ok: true, removed });
      }
      if (req.method === "POST" && sub === "/layout") {
        const body = await readJsonBody(req);
        writeSettings(root, { layout: body && body.layout });
        return sendJson(res, { ok: true, ...state() });
      }
      if (req.method === "POST" && sub === "/open") {
        const body = await readJsonBody(req);
        const layout = readSettings(root).layout;
        let dir;
        if (body && body.workspaceId) {
          const w = findWorkspaceById(body.workspaceId);
          if (!w) throw new Error("找不到对应的工作区");
          dir = memoryDirFor(root, layout, w.path);
        } else if (body && body.sessionId) {
          const cwd = cwdForSession(body.sessionId);
          if (!cwd) throw new Error("找不到当前工作区");
          dir = memoryDirFor(root, layout, cwd);
        } else {
          throw new Error("缺少 workspaceId 或 sessionId");
        }
        ensureMemoryDir(dir);
        openFolderInOS(dir);
        return sendJson(res, { ok: true, path: dir });
      }
      return sendJson(res, { error: "not found" }, 404);
    } catch (error) {
      return sendJson(res, { error: error instanceof Error ? error.message : String(error) }, 400);
    }
  }
  ctx.effect(() => ctx.webServer.register({
    kind: "prefix",
    path: API_PREFIX,
    auth: "required",
    handler: handleRequest
  }));
}
export {
  apply,
  inject,
  name
};
