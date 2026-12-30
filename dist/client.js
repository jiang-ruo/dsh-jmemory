// dsh-jmemory web client —— 由 build.mjs 从 src/client 构建生成，请勿直接编辑。
"use strict";
(() => {
  // src/client/api.ts
  var PLUGIN_NAME = "dsh-jmemory";
  var API = "/" + PLUGIN_NAME + "/api";
  async function requestJson(pathname, options) {
    const res = await fetch(API + pathname, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data && data.error || "HTTP " + res.status);
    return data;
  }
  var getJson = (pathname) => requestJson(pathname);
  var postJson = (pathname, body) => requestJson(pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  async function openLocation(payload) {
    try {
      await postJson("/open", payload);
    } catch (error) {
      window.alert("打不开文件位置：" + (error && error.message || error));
    }
  }

  // src/client/components/memory.tsx
  function createMemoryComponents(React) {
    const h = React.createElement;
    const { useState, useEffect } = React;
    const TYPE_LABEL = { user: "用户", feedback: "反馈", project: "项目", reference: "参考" };
    function MemoryIcon(props) {
      const size = props && props.size || 16;
      return /* @__PURE__ */ h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true"
        },
        /* @__PURE__ */ h("path", { d: "M9 4h6a2 2 0 0 1 2 2v1a4 4 0 0 1 0 8v1a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-1a4 4 0 0 1 0-8V6a2 2 0 0 1 2-2Z" }),
        /* @__PURE__ */ h("path", { d: "M9 9h6M9 13h6" })
      );
    }
    function MemoryCard(props) {
      const item = props.item;
      const [open, setOpen] = useState(false);
      const [text, setText] = useState(item.content);
      const [busy, setBusy] = useState(false);
      const [message, setMessage] = useState("");
      useEffect(() => {
        setText(item.content);
      }, [item.content]);
      async function save() {
        setBusy(true);
        setMessage("");
        try {
          await postJson("/save", {
            workspaceId: item.workspaceId,
            name: item.name,
            description: item.description,
            type: item.type,
            content: text
          });
          setMessage("已保存");
          if (props.onChanged) props.onChanged();
        } catch (error) {
          setMessage("失败：" + (error && error.message || error));
        } finally {
          setBusy(false);
        }
      }
      async function remove() {
        if (!window.confirm("删除这条记忆？不可撤销。")) return;
        setBusy(true);
        setMessage("");
        try {
          await postJson("/delete", { workspaceId: item.workspaceId, name: item.name });
          if (props.onChanged) props.onChanged();
        } catch (error) {
          setMessage("失败：" + (error && error.message || error));
          setBusy(false);
        }
      }
      return /* @__PURE__ */ h("div", { className: "dsmem-card", "data-open": String(open) }, /* @__PURE__ */ h(
        "div",
        {
          className: "dsmem-card-head",
          onClick: () => setOpen(!open),
          role: "button",
          tabIndex: 0,
          onKeyDown: (e) => {
            if (e.key === "Enter" || e.key === " ") setOpen(!open);
          }
        },
        /* @__PURE__ */ h("span", { className: "dsmem-dot", "data-type": item.type || "" }),
        /* @__PURE__ */ h("span", { className: "dsmem-name" }, item.name),
        item.updated ? /* @__PURE__ */ h("span", { className: "dsmem-time" }, "[", item.updated, "]") : null,
        /* @__PURE__ */ h("span", { className: "dsmem-desc" }, item.description || "（无摘要）"),
        /* @__PURE__ */ h("span", { className: "dsmem-badge" }, TYPE_LABEL[item.type] || item.type || "未知"),
        /* @__PURE__ */ h("span", { className: "dsmem-caret" }, open ? "▴" : "▾")
      ), open ? /* @__PURE__ */ h("div", { className: "dsmem-card-body" }, /* @__PURE__ */ h("div", { className: "dsmem-file" }, item.file), /* @__PURE__ */ h(
        "textarea",
        {
          className: "dsmem-textarea",
          value: text,
          rows: 8,
          onChange: (event) => setText(event.target.value)
        }
      ), /* @__PURE__ */ h("div", { className: "dsmem-actions" }, /* @__PURE__ */ h("button", { type: "button", className: "dsmem-btn dsmem-btn-primary", disabled: busy, onClick: save }, "保存"), /* @__PURE__ */ h("button", { type: "button", className: "dsmem-btn dsmem-btn-danger", disabled: busy, onClick: remove }, "删除"), message ? /* @__PURE__ */ h("span", { className: message.indexOf("失败") === 0 ? "dsmem-msg dsmem-msg-error" : "dsmem-msg" }, message) : null)) : null);
    }
    function MemoryList(props) {
      const data = props.data;
      if (!data) return /* @__PURE__ */ h("div", { className: "dsmem-msg" }, "加载中…");
      if (!data.items || data.items.length === 0) {
        return /* @__PURE__ */ h("div", { className: "dsmem-empty" }, /* @__PURE__ */ h("div", { className: "dsmem-empty-title" }, "还没有记忆"), /* @__PURE__ */ h("div", null, "在对话里让模型用 memory_save 保存第一条记忆，或打开已有条目查看。"));
      }
      return /* @__PURE__ */ h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } }, data.items.map((item) => /* @__PURE__ */ h(
        MemoryCard,
        {
          key: String(item.workspaceId || "none") + "/" + item.name,
          item,
          onChanged: props.onChanged
        }
      )));
    }
    return { MemoryIcon, MemoryCard, MemoryList };
  }

  // src/client/styles.css
  var styles_default = '\n.dsmem-page { height: 100%; overflow: auto; box-sizing: border-box; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }\n.dsmem-container { max-width: 920px; margin: 0 auto; padding: 30px 28px 60px; display: flex; flex-direction: column; gap: 18px; }\n.dsmem-conv-container { padding: 18px 18px 40px; display: flex; flex-direction: column; gap: 14px; }\n.dsmem-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }\n.dsmem-title { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -0.01em; }\n.dsmem-title-sm { font-size: 18px; }\n.dsmem-sub { margin-top: 6px; font-size: 13px; color: var(--dsw-alias-label-secondary); }\n.dsmem-layout { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }\n.dsmem-select { font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 5px 8px; }\n.dsmem-ws { border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }\n.dsmem-ws-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); }\n.dsmem-ws-title { font-size: 13px; font-weight: 600; }\n.dsmem-ws-count { margin-left: auto; font-size: 12px; color: var(--dsw-alias-label-secondary); }\n.dsmem-ws-body { padding: 10px; display: flex; flex-direction: column; gap: 8px; }\n.dsmem-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); transition: border-color .15s ease, box-shadow .15s ease; }\n.dsmem-card:hover { border-color: var(--dsw-alias-border-l2); }\n.dsmem-card[data-open="true"] { border-color: var(--dsw-alias-border-l2); box-shadow: 0 1px 4px rgba(0, 0, 0, .08); }\n.dsmem-card-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; cursor: pointer; user-select: none; }\n.dsmem-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-secondary); opacity: .5; }\n.dsmem-dot[data-type="user"] { background: var(--dsw-alias-brand-primary); opacity: 1; }\n.dsmem-dot[data-type="feedback"] { background: var(--dsw-alias-state-warn-primary); opacity: 1; }\n.dsmem-dot[data-type="project"] { background: var(--dsw-alias-state-success-primary); opacity: 1; }\n.dsmem-dot[data-type="reference"] { background: var(--dsw-alias-state-idle-primary); opacity: 1; }\n.dsmem-name { font-size: 13px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; white-space: nowrap; }\n.dsmem-time { flex: none; font-size: 11px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--dsw-alias-label-secondary); white-space: nowrap; }\n.dsmem-desc { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; opacity: .8; }\n.dsmem-badge { flex: none; font-size: 11px; line-height: 18px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }\n.dsmem-caret { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary); }\n.dsmem-card-body { border-top: 1px solid var(--dsw-alias-border-l1); padding: 12px; display: flex; flex-direction: column; gap: 8px; }\n.dsmem-file { font-size: 11px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--dsw-alias-label-secondary); }\n.dsmem-textarea { width: 100%; box-sizing: border-box; min-height: 110px; resize: vertical; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.6; padding: 10px 12px; outline: none; }\n.dsmem-textarea:focus { border-color: var(--dsw-alias-brand-primary); }\n.dsmem-actions { display: flex; align-items: center; gap: 8px; }\n.dsmem-btn { border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 5px 12px; font: inherit; font-size: 12px; cursor: pointer; }\n.dsmem-btn:hover { border-color: var(--dsw-alias-border-l2); }\n.dsmem-btn:disabled { opacity: .5; cursor: default; }\n.dsmem-btn-primary { border-color: transparent; background: var(--dsw-alias-brand-primary); color: #fff; }\n.dsmem-btn-danger { border-color: transparent; background: transparent; color: var(--dsw-alias-state-error-primary); }\n.dsmem-btn-danger:hover { border-color: var(--dsw-alias-state-error-primary); }\n.dsmem-msg { font-size: 12px; color: var(--dsw-alias-label-secondary); }\n.dsmem-msg-error { color: var(--dsw-alias-state-error-primary); }\n.dsmem-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 14px; padding: 40px 20px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }\n.dsmem-empty-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); margin-bottom: 6px; }\n';

  // src/client/components/workspace.tsx
  function createWorkspaceComponents(React, memory) {
    const h = React.createElement;
    const { useState, useEffect, useCallback, useMemo } = React;
    const { MemoryCard, MemoryList } = memory;
    function LayoutSelect(props) {
      const layout = props.layout || "unified";
      return /* @__PURE__ */ h(
        "label",
        {
          className: "dsmem-layout",
          title: "记忆文件放哪：统一管理（~/.dsh/dsh-jmemory/projects/<project>/memory）还是放到各个工作区的 .dsh/dsh-jmemory"
        },
        /* @__PURE__ */ h("span", null, "存储位置"),
        /* @__PURE__ */ h(
          "select",
          {
            className: "dsmem-select",
            value: layout,
            onChange: async (event) => {
              try {
                await postJson("/layout", { layout: event.target.value });
                if (props.onChanged) props.onChanged();
              } catch (error) {
                if (props.onError) props.onError(error && error.message || String(error));
              }
            }
          },
          /* @__PURE__ */ h("option", { value: "unified" }, "统一管理"),
          /* @__PURE__ */ h("option", { value: "workspace" }, "各个工作区")
        )
      );
    }
    function WorkspaceSection(props) {
      const group = props.group;
      return /* @__PURE__ */ h("section", { className: "dsmem-ws" }, /* @__PURE__ */ h("div", { className: "dsmem-ws-head" }, /* @__PURE__ */ h("span", { className: "dsmem-ws-title" }, group.title), /* @__PURE__ */ h("span", { className: "dsmem-ws-count" }, String(group.items.length) + " 条"), /* @__PURE__ */ h(
        "button",
        {
          type: "button",
          className: "dsmem-btn",
          onClick: () => openLocation(group.workspaceId != null ? { workspaceId: group.workspaceId } : {})
        },
        "打开文件位置"
      )), /* @__PURE__ */ h("div", { className: "dsmem-ws-body" }, group.items.map((item) => /* @__PURE__ */ h(
        MemoryCard,
        {
          key: String(item.workspaceId || "none") + "/" + item.name,
          item,
          onChanged: props.onChanged
        }
      ))));
    }
    function AllWorkspacePage() {
      const [data, setData] = useState(null);
      const [info, setInfo] = useState(null);
      const [error, setError] = useState("");
      const load = useCallback(() => {
        Promise.all([getJson("/memories"), getJson("/state")]).then(([value, state]) => {
          setData(value);
          setInfo(state);
          setError("");
        }).catch((err) => setError(err && err.message || String(err)));
      }, []);
      useEffect(() => {
        load();
      }, [load]);
      const groups = useMemo(() => {
        const map = /* @__PURE__ */ new Map();
        if (info && info.workspaces) {
          for (const w of info.workspaces || []) {
            map.set(String(w.id), { key: String(w.id), workspaceId: w.id, title: w.title, items: [] });
          }
        }
        for (const item of data && data.items || []) {
          const key = String(item.workspaceId || "none");
          if (!map.has(key)) {
            map.set(key, { key, workspaceId: item.workspaceId || null, title: item.workspaceTitle || "全部工作区", items: [] });
          }
          map.get(key).items.push(item);
        }
        return Array.from(map.values());
      }, [data, info]);
      return /* @__PURE__ */ h("div", { className: "dsmem-page" }, /* @__PURE__ */ h("style", null, styles_default), /* @__PURE__ */ h("div", { className: "dsmem-container" }, /* @__PURE__ */ h("div", { className: "dsmem-head" }, /* @__PURE__ */ h("div", null, /* @__PURE__ */ h("h1", { className: "dsmem-title" }, "记忆"), /* @__PURE__ */ h("div", { className: "dsmem-sub" }, data ? "所有工作区 · " + data.items.length + " 条记忆" : "读取中…")), data ? /* @__PURE__ */ h(LayoutSelect, { layout: data.layout, onChanged: load, onError: setError }) : null), error ? /* @__PURE__ */ h("div", { className: "dsmem-msg dsmem-msg-error" }, error) : null, data ? groups.length === 0 ? /* @__PURE__ */ h(MemoryList, { data, onChanged: load }) : groups.map((group) => /* @__PURE__ */ h(WorkspaceSection, { key: group.key, group, onChanged: load })) : /* @__PURE__ */ h("div", { className: "dsmem-msg" }, "加载中…")));
    }
    return { LayoutSelect, WorkspaceSection, AllWorkspacePage };
  }

  // src/client/components/conversation.tsx
  function createConversationView(React, memory) {
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;
    const { MemoryList } = memory;
    function CurrentWorkspaceView(props) {
      const sessionId = props && props.sessionId;
      const [data, setData] = useState(null);
      const [error, setError] = useState("");
      const load = useCallback(() => {
        if (!sessionId) {
          setData({ items: [], workspace: null });
          return;
        }
        getJson("/memories?sessionId=" + encodeURIComponent(sessionId)).then((value) => {
          setData(value);
          setError("");
        }).catch((err) => setError(err && err.message || String(err)));
      }, [sessionId]);
      useEffect(() => {
        load();
      }, [load]);
      const title = data && data.workspace && data.workspace.title ? data.workspace.title : "当前工作区";
      return /* @__PURE__ */ h("div", { className: "dsmem-page" }, /* @__PURE__ */ h("style", null, styles_default), /* @__PURE__ */ h("div", { className: "dsmem-conv-container" }, /* @__PURE__ */ h("div", { className: "dsmem-head" }, /* @__PURE__ */ h("div", null, /* @__PURE__ */ h("div", { className: "dsmem-title dsmem-title-sm" }, "记忆"), /* @__PURE__ */ h("div", { className: "dsmem-sub" }, title)), sessionId ? /* @__PURE__ */ h("button", { type: "button", className: "dsmem-btn", onClick: () => openLocation({ sessionId }) }, "打开文件位置") : null), error ? /* @__PURE__ */ h("div", { className: "dsmem-msg dsmem-msg-error" }, error) : null, data ? /* @__PURE__ */ h(MemoryList, { data, onChanged: load }) : /* @__PURE__ */ h("div", { className: "dsmem-msg" }, "加载中…")));
    }
    return { CurrentWorkspaceView };
  }

  // src/client/index.tsx
  window.__ModuleLoader__.load({
    id: PLUGIN_NAME,
    factory(require2) {
      const React = require2("react");
      const memory = createMemoryComponents(React);
      const { AllWorkspacePage } = createWorkspaceComponents(React, memory);
      const { CurrentWorkspaceView } = createConversationView(React, memory);
      return {
        inject: ["slots"],
        apply(ctx) {
          ctx.slots.inject(
            "sidebar.panellist",
            () => ctx.slots.register({ name: "sidebar.panellist", id: PLUGIN_NAME, order: 60, label: "记忆" }, memory.MemoryIcon)
          );
          ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PLUGIN_NAME }, AllWorkspacePage));
          ctx.slots.inject(
            "conversation.view",
            () => ctx.slots.register({ name: "conversation.view", id: PLUGIN_NAME, order: 100, label: "记忆" }, CurrentWorkspaceView)
          );
        }
      };
    }
  });
})();
