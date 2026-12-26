// DSH Web 前端注入的全局契约，以及浏览器端源码需要的环境声明。
//
// 这里只声明运行时真实存在、但本仓库拿不到类型定义的东西：
//   - window.__ModuleLoader__：宿主页面在加载插件产物前注入的模块加载器；
//   - window.alert / window.confirm：组件里直接使用的浏览器 API；
//   - styles.css：由 esbuild 的 text loader 内联为字符串默认导出；
//   - 全局 JSX 命名空间：@types/react 19 只保留 React.JSX，而 tsconfig 走的是
//     jsx: "react" + jsxFactory: "h" 的经典转换，类型检查仍从全局 JSX 取。
//
// 本文件保持脚本形态（没有顶层 import/export），这样 `declare module '*.css'`
// 才是全局的 ambient 声明，而不是对某个已有模块的增强。

// 宿主 factory(require) 注入的 require：目前只认 'react'。
interface ModuleLoaderRequire {
  (id: 'react'): typeof import('react')
  (id: string): unknown
}

interface ModuleLoaderDefinition {
  id: string
  factory(require: ModuleLoaderRequire): unknown
}

interface Window {
  __ModuleLoader__: {
    load(definition: ModuleLoaderDefinition): void
  }
  alert(message?: string): void
  confirm(message?: string): boolean
}

// tsconfig 的 lib 只有 ES2023，没有 DOM；浏览器运行时里 window 是存在的。
declare var window: Window & typeof globalThis

// 经典 JSX 转换（h = React.createElement）按全局 JSX 命名空间检查元素。
type ReactJSXElement = import('react').JSX.Element
type ReactJSXElementClass = import('react').JSX.ElementClass
type ReactJSXElementAttributesProperty = import('react').JSX.ElementAttributesProperty
type ReactJSXElementChildrenAttribute = import('react').JSX.ElementChildrenAttribute
type ReactJSXIntrinsicAttributes = import('react').JSX.IntrinsicAttributes
type ReactJSXIntrinsicClassAttributes<T> = import('react').JSX.IntrinsicClassAttributes<T>
type ReactJSXIntrinsicElements = import('react').JSX.IntrinsicElements

namespace JSX {
  interface Element extends ReactJSXElement {}
  interface ElementClass extends ReactJSXElementClass {}
  interface ElementAttributesProperty extends ReactJSXElementAttributesProperty {}
  interface ElementChildrenAttribute extends ReactJSXElementChildrenAttribute {}
  interface IntrinsicAttributes extends ReactJSXIntrinsicAttributes {}
  interface IntrinsicClassAttributes<T> extends ReactJSXIntrinsicClassAttributes<T> {}
  interface IntrinsicElements extends ReactJSXIntrinsicElements {}
}

// @types/react 的 global.d.ts 在没有 DOM lib 时把元素接口声明为空壳；
// 组件只读取下面两个受控字段，按运行时真实的 DOM 类型补上。
interface HTMLTextAreaElement {
  value: string
}

interface HTMLSelectElement {
  value: string
}

// esbuild 的 text loader 把样式文件内容作为字符串默认导出（见 build.mjs）。
declare module '*.css' {
  const css: string
  export default css
}
