// dsh-jmemory 浏览器端的 HTTP 客户端：统一封装宿主挂载的 /dsh-jmemory/api 路由。
//
// 每个请求都走同一个前缀，并且把「非 2xx」翻译成 Error 抛出——这样组件侧只要一个
// try/catch 就能同时处理网络失败和服务端返回的 { error } 文案。

// 必须与 package.json 的 name 一致：宿主按这个名字注册 client，路由也按它挂载。
export const PLUGIN_NAME = 'dsh-jmemory'

const API = '/' + PLUGIN_NAME + '/api'

// 统一的 JSON 请求。失败时优先采用服务端给出的 { error } 文案，没有就回退到 HTTP 状态码。
export async function requestJson<T = unknown>(pathname: string, options?: RequestInit): Promise<T> {
  const res = await fetch(API + pathname, options)
  // 响应体未必是 JSON（例如 404 的纯文本），解析失败先退回空对象，免得拼错误信息时再抛一次。
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status))
  return data
}

export const getJson = <T = unknown>(pathname: string) => requestJson<T>(pathname)

export const postJson = <T = unknown>(pathname: string, body: unknown) =>
  requestJson<T>(pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

// 打开文件位置时传给宿主的定位参数：工作区或会话二选一。
interface OpenLocationPayload {
  workspaceId?: string
  sessionId?: string
}

// 让系统文件管理器打开某条记忆所在的位置（工作区或会话由 payload 指定）。
// 这是纯辅助动作：打开失败只弹一个提示，不打断页面上的编辑流程。
export async function openLocation(payload: OpenLocationPayload) {
  try {
    await postJson('/open', payload)
  } catch (error: any) {
    window.alert('打不开文件位置：' + ((error && error.message) || error))
  }
}
