// dsh-jmemory 构建脚本：把 src/ 的源码打成 dist/ 下的运行产物。
//
// host 半部 src/index.js → dist/index.js：ESM，Node 直接 import。
// 浏览器半部 src/client/index.jsx → dist/client.js：必须继续走
// window.__ModuleLoader__.load 的加载契约，所以固定输出 iife；styles.css 走
// esbuild 的 text loader 变成字符串，运行时仍由组件以 <style> 注入。

import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 用脚本自身的位置定位项目根，保证从任意目录调用都指向同一对入口 / 产物。
const root = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.join(root, 'dist')

// 先清空 dist：换名/删掉的源码不会在旧产物里留尸，dist 永远等于「本次 src 的构建结果」。
fs.rmSync(distDir, { recursive: true, force: true })

// host 半部：Node ESM，打成单文件；package.json 的 main / exports["."] 指向它。
await build({
  entryPoints: [path.join(root, 'src/index.js')],
  outfile: path.join(distDir, 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  charset: 'utf8',
  logLevel: 'info',
  banner: { js: '// dsh-jmemory host —— 由 build.mjs 从 src 构建生成，请勿直接编辑。' },
})

// 浏览器半部：iife + JSX transform（jsxFactory 是组件里定义的 h）+ CSS 变字符串。
await build({
  entryPoints: [path.join(root, 'src/client/index.jsx')],
  outfile: path.join(distDir, 'client.js'),
  bundle: true,
  format: 'iife', // 不设 globalName：不往全局挂东西，也不污染全局词法作用域
  platform: 'browser',
  target: 'es2020',
  jsx: 'transform',
  jsxFactory: 'h', // 组件里 const h = React.createElement
  loader: { '.css': 'text' },
  charset: 'utf8', // 保留中文字面量，别转成 \u 转义
  logLevel: 'info',
  banner: { js: '// dsh-jmemory web client —— 由 build.mjs 从 src/client 构建生成，请勿直接编辑。' },
})
