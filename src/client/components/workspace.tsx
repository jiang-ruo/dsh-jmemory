// 「全部工作区」主页面及其小组件：存储位置选择、按工作区分组的区块、整页容器。
//
// React hooks 与 MemoryCard 都由工厂参数注入（见 createWorkspaceComponents）；
// CSS 文本由 esbuild 的 text loader 从 styles.css 内联进来。

import type * as ReactTypes from 'react'
import CSS from '../styles.css'
import { getJson, postJson, openLocation } from '../api.js'
import type { MemoryComponents, MemoryItem, MemoryLayout, MemoriesResponse } from './memory.js'

// 按工作区分组后的区块数据。
interface WorkspaceGroup {
  key: string
  workspaceId: string | null
  title: string
  items: MemoryItem[]
}

// /state 返回的单个工作区。
interface WorkspaceState {
  id: string
  title: string
  path: string
  projectId: string
  count: number
}

// /state 的响应。
interface StateResponse {
  layout: MemoryLayout
  root: string
  workspaces: WorkspaceState[]
}

interface LayoutSelectProps {
  layout?: MemoryLayout | null
  onChanged?: () => void
  onError?: (message: string) => void
}

interface WorkspaceSectionProps {
  group: WorkspaceGroup
  onChanged?: () => void
}

// 生成主页面相关组件（LayoutSelect / WorkspaceSection / AllWorkspacePage）。
export function createWorkspaceComponents(React: typeof ReactTypes, memory: MemoryComponents) {
  const h = React.createElement
  const { useState, useEffect, useCallback, useMemo } = React
  const { MemoryCard, MemoryList } = memory

  // 「存储位置」下拉：切换 unified / workspace 两种布局，成功后让父级重新加载数据。
  function LayoutSelect(props: LayoutSelectProps) {
    const layout = props.layout || 'unified'
    return (
      <label
        className="dsmem-layout"
        title="记忆文件放哪：统一管理（~/.dsh/dsh-jmemory/projects/<project>/memory）还是放到各个工作区的 .dsh/dsh-jmemory"
      >
        <span>存储位置</span>
        <select
          className="dsmem-select"
          value={layout}
          onChange={async (event) => {
            try {
              await postJson('/layout', { layout: event.target.value })
              if (props.onChanged) props.onChanged()
            } catch (error: any) {
              if (props.onError) props.onError((error && error.message) || String(error))
            }
          }}
        >
          <option value="unified">统一管理</option>
          <option value="workspace">各个工作区</option>
        </select>
      </label>
    )
  }

  // 一个工作区的分组区块：标题 + 条数 + 「打开文件位置」按钮 + 该组的记忆卡片。
  function WorkspaceSection(props: WorkspaceSectionProps) {
    const group = props.group
    return (
      <section className="dsmem-ws">
        <div className="dsmem-ws-head">
          <span className="dsmem-ws-title">{group.title}</span>
          <span className="dsmem-ws-count">{String(group.items.length) + ' 条'}</span>
          <button
            type="button"
            className="dsmem-btn"
            onClick={() => openLocation(group.workspaceId != null ? { workspaceId: group.workspaceId } : {})}
          >打开文件位置</button>
        </div>
        <div className="dsmem-ws-body">
          {group.items.map((item) => (
            <MemoryCard
              key={String(item.workspaceId || 'none') + '/' + item.name}
              item={item}
              onChanged={props.onChanged}
            />
          ))}
        </div>
      </section>
    )
  }

  // 主页面：一次拉 /memories + /state，按工作区分组（分组里先放没有条目的工作区）。
  function AllWorkspacePage() {
    const [data, setData] = useState<MemoriesResponse | null>(null)
    const [info, setInfo] = useState<StateResponse | null>(null)
    const [error, setError] = useState('')
    const load = useCallback(() => {
      Promise.all([getJson<MemoriesResponse>('/memories'), getJson<StateResponse>('/state')])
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

    // 分组依据：先用 /state 的工作区列表铺底（空工作区也要显示），
    // 再把 /memories 的条目按 workspaceId 归进去，找不到的分到「全部工作区」组。
    const groups = useMemo(() => {
      const map = new Map<string, WorkspaceGroup>()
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
        map.get(key)!.items.push(item)
      }
      return Array.from(map.values())
    }, [data, info])

    return (
      <div className="dsmem-page">
        <style>{CSS}</style>
        <div className="dsmem-container">
          <div className="dsmem-head">
            <div>
              <h1 className="dsmem-title">记忆</h1>
              <div className="dsmem-sub">
                {data ? '所有工作区 · ' + data.items.length + ' 条记忆' : '读取中…'}
              </div>
            </div>
            {data ? <LayoutSelect layout={data.layout} onChanged={load} onError={setError} /> : null}
          </div>
          {error ? <div className="dsmem-msg dsmem-msg-error">{error}</div> : null}
          {data ? (
            groups.length === 0 ? (
              <MemoryList data={data} onChanged={load} />
            ) : (
              groups.map((group) => <WorkspaceSection key={group.key} group={group} onChanged={load} />)
            )
          ) : (
            <div className="dsmem-msg">加载中…</div>
          )}
        </div>
      </div>
    )
  }

  return { LayoutSelect, WorkspaceSection, AllWorkspacePage }
}
