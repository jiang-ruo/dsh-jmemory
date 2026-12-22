// dsh-jmemory web client: left sidebar entry (all workspaces) and a
// conversation tab (current workspace). Plain JS — no bundler, loads through
// window.__ModuleLoader__.

// Must equal package.json's `name` (the browser half cannot import JSON).
// Wrapped in an IIFE: a top-level const would leak into the shared script
// global lexical scope and a second evaluation would throw "already declared".
;(function () {
const PLUGIN_NAME = 'dsh-jmemory'

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo } = React

    const API = '/' + PLUGIN_NAME + '/api'

    const CSS = `
.dsmem-page { height: 100%; overflow: auto; box-sizing: border-box; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.dsmem-container { max-width: 920px; margin: 0 auto; padding: 30px 28px 60px; display: flex; flex-direction: column; gap: 18px; }
.dsmem-conv-container { padding: 18px 18px 40px; display: flex; flex-direction: column; gap: 14px; }
.dsmem-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.dsmem-title { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -0.01em; }
.dsmem-title-sm { font-size: 18px; }
.dsmem-sub { margin-top: 6px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.dsmem-layout { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsmem-select { font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 5px 8px; }
.dsmem-ws { border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.dsmem-ws-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsmem-ws-title { font-size: 13px; font-weight: 600; }
.dsmem-ws-count { margin-left: auto; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsmem-ws-body { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.dsmem-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); transition: border-color .15s ease, box-shadow .15s ease; }
.dsmem-card:hover { border-color: var(--dsw-alias-border-l2); }
.dsmem-card[data-open="true"] { border-color: var(--dsw-alias-border-l2); box-shadow: 0 1px 4px rgba(0, 0, 0, .08); }
.dsmem-card-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; cursor: pointer; user-select: none; }
.dsmem-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--dsw-alias-label-secondary); opacity: .5; }
.dsmem-dot[data-type="user"] { background: var(--dsw-alias-brand-primary); opacity: 1; }
.dsmem-dot[data-type="feedback"] { background: var(--dsw-alias-state-warn-primary); opacity: 1; }
.dsmem-dot[data-type="project"] { background: var(--dsw-alias-state-success-primary); opacity: 1; }
.dsmem-dot[data-type="reference"] { background: var(--dsw-alias-state-idle-primary); opacity: 1; }
.dsmem-name { font-size: 13px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; white-space: nowrap; }
.dsmem-desc { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; opacity: .8; }
.dsmem-badge { flex: none; font-size: 11px; line-height: 18px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsmem-caret { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsmem-card-body { border-top: 1px solid var(--dsw-alias-border-l1); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.dsmem-file { font-size: 11px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; color: var(--dsw-alias-label-secondary); }
.dsmem-textarea { width: 100%; box-sizing: border-box; min-height: 110px; resize: vertical; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.6; padding: 10px 12px; outline: none; }
.dsmem-textarea:focus { border-color: var(--dsw-alias-brand-primary); }
.dsmem-actions { display: flex; align-items: center; gap: 8px; }
.dsmem-btn { border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 5px 12px; font: inherit; font-size: 12px; cursor: pointer; }
.dsmem-btn:hover { border-color: var(--dsw-alias-border-l2); }
.dsmem-btn:disabled { opacity: .5; cursor: default; }
.dsmem-btn-primary { border-color: transparent; background: var(--dsw-alias-brand-primary); color: #fff; }
.dsmem-btn-danger { border-color: transparent; background: transparent; color: var(--dsw-alias-state-error-primary); }
.dsmem-btn-danger:hover { border-color: var(--dsw-alias-state-error-primary); }
.dsmem-msg { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsmem-msg-error { color: var(--dsw-alias-state-error-primary); }
.dsmem-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 14px; padding: 40px 20px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dsmem-empty-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); margin-bottom: 6px; }
`

    async function requestJson(pathname, options) {
      const res = await fetch(API + pathname, options)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status))
      return data
    }
    const getJson = (pathname) => requestJson(pathname)
    const postJson = (pathname, body) =>
      requestJson(pathname, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    async function openLocation(payload) {
      try {
        await postJson('/open', payload)
      } catch (error) {
        window.alert('打不开文件位置：' + ((error && error.message) || error))
      }
    }

    const TYPE_LABEL = { user: '用户', feedback: '反馈', project: '项目', reference: '参考' }

    function MemoryIcon(props) {
      const size = (props && props.size) || 16
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', { d: 'M9 4h6a2 2 0 0 1 2 2v1a4 4 0 0 1 0 8v1a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-1a4 4 0 0 1 0-8V6a2 2 0 0 1 2-2Z' }),
        h('path', { d: 'M9 9h6M9 13h6' }),
      )
    }

    function MemoryCard(props) {
      const item = props.item
      const [open, setOpen] = useState(false)
      const [text, setText] = useState(item.content)
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')

      useEffect(() => {
        setText(item.content)
      }, [item.content])

      async function save() {
        setBusy(true)
        setMessage('')
        try {
          await postJson('/save', {
            workspaceId: item.workspaceId,
            name: item.name,
            description: item.description,
            type: item.type,
            content: text,
          })
          setMessage('已保存')
          if (props.onChanged) props.onChanged()
        } catch (error) {
          setMessage('失败：' + ((error && error.message) || error))
        } finally {
          setBusy(false)
        }
      }

      async function remove() {
        if (!window.confirm('删除这条记忆？不可撤销。')) return
        setBusy(true)
        setMessage('')
        try {
          await postJson('/delete', { workspaceId: item.workspaceId, name: item.name })
          if (props.onChanged) props.onChanged()
        } catch (error) {
          setMessage('失败：' + ((error && error.message) || error))
          setBusy(false)
        }
      }

      return h(
        'div',
        { className: 'dsmem-card', 'data-open': String(open) },
        h(
          'div',
          { className: 'dsmem-card-head', onClick: () => setOpen(!open), role: 'button', tabIndex: 0,
            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') setOpen(!open) } },
          h('span', { className: 'dsmem-dot', 'data-type': item.type || '' }),
          h('span', { className: 'dsmem-name' }, item.name),
          h('span', { className: 'dsmem-desc' }, item.description || '（无摘要）'),
          h('span', { className: 'dsmem-badge' }, TYPE_LABEL[item.type] || item.type || '未知'),
          h('span', { className: 'dsmem-caret' }, open ? '▴' : '▾'),
        ),
        open
          ? h(
              'div',
              { className: 'dsmem-card-body' },
              h('div', { className: 'dsmem-file' }, item.file),
              h('textarea', {
                className: 'dsmem-textarea',
                value: text,
                rows: 8,
                onChange: (event) => setText(event.target.value),
              }),
              h(
                'div',
                { className: 'dsmem-actions' },
                h('button', { type: 'button', className: 'dsmem-btn dsmem-btn-primary', disabled: busy, onClick: save }, '保存'),
                h('button', { type: 'button', className: 'dsmem-btn dsmem-btn-danger', disabled: busy, onClick: remove }, '删除'),
                message ? h('span', { className: message.indexOf('失败') === 0 ? 'dsmem-msg dsmem-msg-error' : 'dsmem-msg' }, message) : null,
              ),
            )
          : null,
      )
    }

    function MemoryList(props) {
      const data = props.data
      if (!data) return h('div', { className: 'dsmem-msg' }, '加载中…')
      if (!data.items || data.items.length === 0) {
        return h(
          'div',
          { className: 'dsmem-empty' },
          h('div', { className: 'dsmem-empty-title' }, '还没有记忆'),
          h('div', null, '在对话里让模型用 memory_save 保存第一条记忆，或打开已有条目查看。'),
        )
      }
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        data.items.map((item) =>
          h(MemoryCard, { key: String(item.workspaceId || 'none') + '/' + item.name, item, onChanged: props.onChanged }),
        ),
      )
    }

    function LayoutSelect(props) {
      const layout = props.layout || 'unified'
      return h(
        'label',
        { className: 'dsmem-layout', title: '记忆文件放哪：统一管理（~/.dsh/dsh-jmemory/projects/<project>/memory）还是放到各个工作区的 .dsh/dsh-jmemory' },
        h('span', null, '存储位置'),
        h(
          'select',
          {
            className: 'dsmem-select',
            value: layout,
            onChange: async (event) => {
              try {
                await postJson('/layout', { layout: event.target.value })
                if (props.onChanged) props.onChanged()
              } catch (error) {
                if (props.onError) props.onError((error && error.message) || String(error))
              }
            },
          },
          h('option', { value: 'unified' }, '统一管理'),
          h('option', { value: 'workspace' }, '各个工作区'),
        ),
      )
    }

    function WorkspaceSection(props) {
      const group = props.group
      return h(
        'section',
        { className: 'dsmem-ws' },
        h(
          'div',
          { className: 'dsmem-ws-head' },
          h('span', { className: 'dsmem-ws-title' }, group.title),
          h('span', { className: 'dsmem-ws-count' }, String(group.items.length) + ' 条'),
          h(
            'button',
            {
              type: 'button',
              className: 'dsmem-btn',
              onClick: () => openLocation(group.workspaceId != null ? { workspaceId: group.workspaceId } : {}),
            },
            '打开文件位置',
          ),
        ),
        h(
          'div',
          { className: 'dsmem-ws-body' },
          group.items.map((item) =>
            h(MemoryCard, { key: String(item.workspaceId || 'none') + '/' + item.name, item, onChanged: props.onChanged }),
          ),
        ),
      )
    }

    function AllWorkspacePage() {
      const [data, setData] = useState(null)
      const [info, setInfo] = useState(null)
      const [error, setError] = useState('')
      const load = useCallback(() => {
        Promise.all([getJson('/memories'), getJson('/state')])
          .then(([value, state]) => {
            setData(value)
            setInfo(state)
            setError('')
          })
          .catch((err) => setError((err && err.message) || String(err)))
      }, [])
      useEffect(() => {
        load()
      }, [load])

      const groups = useMemo(() => {
        const map = new Map()
        if (info && info.workspaces) {
          for (const w of info.workspaces || []) {
            map.set(String(w.id), { key: String(w.id), workspaceId: w.id, title: w.title, items: [] })
          }
        }
        for (const item of (data && data.items) || []) {
          const key = String(item.workspaceId || 'none')
          if (!map.has(key)) {
            map.set(key, { key, workspaceId: item.workspaceId || null, title: item.workspaceTitle || '全部工作区', items: [] })
          }
          map.get(key).items.push(item)
        }
        return Array.from(map.values())
      }, [data, info])

      return h(
        'div',
        { className: 'dsmem-page' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'dsmem-container' },
          h(
            'div',
            { className: 'dsmem-head' },
            h(
              'div',
              null,
              h('h1', { className: 'dsmem-title' }, '记忆'),
              h('div', { className: 'dsmem-sub' }, data ? '所有工作区 · ' + data.items.length + ' 条记忆' : '读取中…'),
            ),
            data ? h(LayoutSelect, { layout: data.layout, onChanged: load, onError: setError }) : null,
          ),
          error ? h('div', { className: 'dsmem-msg dsmem-msg-error' }, error) : null,
          data
            ? (groups.length === 0
                ? h(MemoryList, { data, onChanged: load })
                : groups.map((group) => h(WorkspaceSection, { key: group.key, group, onChanged: load })))
            : h('div', { className: 'dsmem-msg' }, '加载中…'),
        ),
      )
    }

    function CurrentWorkspaceView(props) {
      const sessionId = props && props.sessionId
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const load = useCallback(() => {
        if (!sessionId) {
          setData({ items: [], workspace: null })
          return
        }
        getJson('/memories?sessionId=' + encodeURIComponent(sessionId))
          .then((value) => {
            setData(value)
            setError('')
          })
          .catch((err) => setError((err && err.message) || String(err)))
      }, [sessionId])
      useEffect(() => {
        load()
      }, [load])

      const title = data && data.workspace && data.workspace.title ? data.workspace.title : '当前工作区'
      return h(
        'div',
        { className: 'dsmem-page' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'dsmem-conv-container' },
          h(
            'div',
            { className: 'dsmem-head' },
            h(
              'div',
              null,
              h('div', { className: 'dsmem-title dsmem-title-sm' }, '记忆'),
              h('div', { className: 'dsmem-sub' }, title),
            ),
            sessionId
              ? h('button', { type: 'button', className: 'dsmem-btn', onClick: () => openLocation({ sessionId }) }, '打开文件位置')
              : null,
          ),
          error ? h('div', { className: 'dsmem-msg dsmem-msg-error' }, error) : null,
          data ? h(MemoryList, { data, onChanged: load }) : h('div', { className: 'dsmem-msg' }, '加载中…'),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PLUGIN_NAME, order: 60, label: '记忆' }, MemoryIcon),
        )
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PLUGIN_NAME }, AllWorkspacePage))
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register({ name: 'conversation.view', id: PLUGIN_NAME, order: 100, label: '记忆' }, CurrentWorkspaceView),
        )
      },
    }
  },
})
})()
