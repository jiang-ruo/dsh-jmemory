// 记忆条目的展示与编辑组件：侧栏图标、可展开的单条卡片、以及列表容器。
//
// React 由宿主在 factory(require) 里注入，所以这里用工厂函数接收它；源码不直接
// import 'react'——构建期没有这个依赖，只有宿主运行时才有。

import type * as ReactTypes from 'react'
import { postJson } from '../api.js'

// 存储位置：统一管理（unified）或放到各个工作区（workspace）。
export type MemoryLayout = 'unified' | 'workspace'

// 一条记忆条目：服务端 readMemories 的字段，加上列表接口附带的工作区归属信息。
export interface MemoryItem {
  name: string
  description: string
  type: string
  file: string
  content: string
  /** 最后更新时间（`YYYY-MM-DD HH:mm`）；索引行里没有时为空串。 */
  updated: string
  workspaceId: string | null
  workspaceTitle?: string
  projectId?: string
}

// 记忆条目所属的工作区（会话没有对应工作区时 id 为 null，title 退回目录名）。
export interface MemoryWorkspace {
  id: string | null
  title: string
  path?: string
}

// 列表接口 /memories 的响应。
export interface MemoriesResponse {
  layout: MemoryLayout
  workspace: MemoryWorkspace | null
  items: MemoryItem[]
}

// MemoryList 只依赖 items：会话页在没有 sessionId 时给出的是只有 items 的空壳。
export interface MemoryListData {
  items?: MemoryItem[] | null
}

interface MemoryIconProps {
  size?: number
}

interface MemoryCardProps {
  item: MemoryItem
  onChanged?: () => void
}

interface MemoryListProps {
  data: MemoryListData | null | undefined
  onChanged?: () => void
}

// 生成记忆相关组件（MemoryIcon / MemoryCard / MemoryList）。
export function createMemoryComponents(React: typeof ReactTypes) {
  const h = React.createElement
  const { useState, useEffect } = React

  // 类型 → 中文展示名；未知类型回退到原始 type 文本，再没有就是「未知」。
  const TYPE_LABEL: Record<string, string> = { user: '用户', feedback: '反馈', project: '项目', reference: '参考' }

  // 侧栏「记忆」入口的图标（内存条样式）；size 可由调用方覆盖。
  function MemoryIcon(props: MemoryIconProps) {
    const size = (props && props.size) || 16
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M9 4h6a2 2 0 0 1 2 2v1a4 4 0 0 1 0 8v1a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-1a4 4 0 0 1 0-8V6a2 2 0 0 1 2-2Z" />
        <path d="M9 9h6M9 13h6" />
      </svg>
    )
  }

  // 一条记忆卡片：点标题行展开/收起；展开后可编辑正文、保存或删除。
  function MemoryCard(props: MemoryCardProps) {
    const item = props.item
    const [open, setOpen] = useState(false)
    const [text, setText] = useState(item.content)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')

    // 列表刷新后 item.content 可能来自新数据，同步回输入框，避免显示上一次的旧文本。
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
      } catch (error: any) {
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
      } catch (error: any) {
        setMessage('失败：' + ((error && error.message) || error))
        setBusy(false)
      }
    }

    return (
      <div className="dsmem-card" data-open={String(open)}>
        <div
          className="dsmem-card-head"
          onClick={() => setOpen(!open)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setOpen(!open)
          }}
        >
          <span className="dsmem-dot" data-type={item.type || ''} />
          <span className="dsmem-name">{item.name}</span>
          {item.updated ? <span className="dsmem-time">[{item.updated}]</span> : null}
          <span className="dsmem-desc">{item.description || '（无摘要）'}</span>
          <span className="dsmem-badge">{TYPE_LABEL[item.type] || item.type || '未知'}</span>
          <span className="dsmem-caret">{open ? '▴' : '▾'}</span>
        </div>
        {open ? (
          <div className="dsmem-card-body">
            <div className="dsmem-file">{item.file}</div>
            <textarea
              className="dsmem-textarea"
              value={text}
              rows={8}
              onChange={(event) => setText(event.target.value)}
            />
            <div className="dsmem-actions">
              <button type="button" className="dsmem-btn dsmem-btn-primary" disabled={busy} onClick={save}>保存</button>
              <button type="button" className="dsmem-btn dsmem-btn-danger" disabled={busy} onClick={remove}>删除</button>
              {message ? <span className={message.indexOf('失败') === 0 ? 'dsmem-msg dsmem-msg-error' : 'dsmem-msg'}>{message}</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  // 列表容器：加载中 / 空列表 / 正常列表三种形态。
  function MemoryList(props: MemoryListProps) {
    const data = props.data
    if (!data) return <div className="dsmem-msg">加载中…</div>
    if (!data.items || data.items.length === 0) {
      return (
        <div className="dsmem-empty">
          <div className="dsmem-empty-title">还没有记忆</div>
          <div>在对话里让模型用 memory_save 保存第一条记忆，或打开已有条目查看。</div>
        </div>
      )
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {data.items.map((item) => (
          <MemoryCard
            key={String(item.workspaceId || 'none') + '/' + item.name}
            item={item}
            onChanged={props.onChanged}
          />
        ))}
      </div>
    )
  }

  return { MemoryIcon, MemoryCard, MemoryList }
}

// createMemoryComponents 的返回类型：三个记忆相关组件。
export type MemoryComponents = ReturnType<typeof createMemoryComponents>
