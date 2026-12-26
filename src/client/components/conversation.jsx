// 「当前工作区」会话标签页：按 sessionId 读取该会话所在工作区的记忆列表。
//
// CSS 文本由 esbuild 的 text loader 内联；MemoryList 复用 memory 组件工厂的那一份。

import CSS from '../styles.css'
import { getJson, openLocation } from '../api.js'

// 生成会话页组件 CurrentWorkspaceView。
export function createConversationView(React, memory) {
  const h = React.createElement
  const { useState, useEffect, useCallback } = React
  const { MemoryList } = memory

  function CurrentWorkspaceView(props) {
    const sessionId = props && props.sessionId
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const load = useCallback(() => {
      // 没有 sessionId 就没什么可查：给一个空列表，避免发出无意义的请求。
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
    return (
      <div className="dsmem-page">
        <style>{CSS}</style>
        <div className="dsmem-conv-container">
          <div className="dsmem-head">
            <div>
              <div className="dsmem-title dsmem-title-sm">记忆</div>
              <div className="dsmem-sub">{title}</div>
            </div>
            {sessionId ? (
              <button type="button" className="dsmem-btn" onClick={() => openLocation({ sessionId })}>打开文件位置</button>
            ) : null}
          </div>
          {error ? <div className="dsmem-msg dsmem-msg-error">{error}</div> : null}
          {data ? <MemoryList data={data} onChanged={load} /> : <div className="dsmem-msg">加载中…</div>}
        </div>
      </div>
    )
  }

  return { CurrentWorkspaceView }
}
