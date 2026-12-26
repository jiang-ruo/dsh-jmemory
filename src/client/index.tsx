// dsh-jmemory 的 web 客户端入口：左侧栏入口（全部工作区）+ 会话标签页（当前工作区）。
// 源码为 TSX，由 build.mjs 用 esbuild 打回单文件 dist/client.js，经 window.__ModuleLoader__ 加载。
//
// 外层 IIFE 是加载契约的一部分：顶层 const 会泄漏进共享脚本的全局词法作用域，
// 第二次求值还会因「已声明」而抛错，所以构建产物必须整体包在 IIFE 里。

import { PLUGIN_NAME } from './api.js'
import { createMemoryComponents } from './components/memory.js'
import { createWorkspaceComponents } from './components/workspace.js'
import { createConversationView } from './components/conversation.js'

// 宿主注入的 slots 注册面：只声明本入口实际用到的两个方法。
interface SlotRegistration {
  name: string
  id?: string
  key?: string
  order?: number
  label?: string
}

interface ClientContext {
  slots: {
    inject(name: string, callback: () => unknown): unknown
    register(options: SlotRegistration, component: unknown): unknown
  }
}

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    // 宿主注入的 react 是整个 factory 里唯一的运行时依赖。
    const React = require('react')
    const memory = createMemoryComponents(React)
    const { AllWorkspacePage } = createWorkspaceComponents(React, memory)
    const { CurrentWorkspaceView } = createConversationView(React, memory)

    return {
      inject: ['slots'],
      apply(ctx: ClientContext) {
        // 侧栏入口：图标带「记忆」标签，点开是「全部工作区」记忆页。
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PLUGIN_NAME, order: 60, label: '记忆' }, memory.MemoryIcon),
        )
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PLUGIN_NAME }, AllWorkspacePage))
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register({ name: 'conversation.view', id: PLUGIN_NAME, order: 100, label: '记忆' }, CurrentWorkspaceView),
        )
      },
    }
  },
})
