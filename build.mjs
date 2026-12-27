// dsh-jmemory 构建脚本：把 src/ 的源码打成 dist/ 下的运行产物与类型声明。
//
// 三个步骤，顺序有依赖：
//   1) esbuild → dist/index.js   宿主半部：ESM，Node 直接 import。
//   2) esbuild → dist/client.js  浏览器半部：必须继续走 window.__ModuleLoader__.load
//      的加载契约，所以固定输出 iife；styles.css 走 text loader 变成字符串。
//   3) tsc --emitDeclarationOnly → dist/**/*.d.ts，随后只保留 dist/index.d.ts
//      esbuild 不做类型、也不产声明，声明必须由 tsc 单独产出；只覆盖宿主与 core，
//      客户端是打包成 IIFE 的脚本，没有对外类型入口。

import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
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
  entryPoints: [path.join(root, 'src/index.ts')],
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
  entryPoints: [path.join(root, 'src/client/index.tsx')],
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

// 类型声明：用项目自带的 tsc，走 tsconfig.types.json（emitDeclarationOnly）。
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(root, 'tsconfig.types.json')],
  { stdio: 'inherit' },
)

// 只保留对外入口的声明。tsc 会顺着 src/index.ts 的 import 给每个内部模块都产一份 .d.ts，
// 但这些模块在 dist 里并没有独立的 JS（都被打进 index.js），使用方也不可达；
// 留着只会让人误以为 dist 里还有 prompt.js / core/memory.js 之类的文件。
const entryDeclaration = path.join(distDir, 'index.d.ts')
const entryText = fs.readFileSync(entryDeclaration, 'utf8')

// 入口声明一旦引用本地声明文件，裁剪就会把类型入口弄坏——这种情况保留整棵声明树。
if (/from\s+['"]\.\.?\//.test(entryText) || /import\(\s*['"]\.\.?\//.test(entryText)) {
  console.warn('[build] dist/index.d.ts 引用了本地声明文件，保留完整声明目录')
} else {
  pruneDeclarations(distDir)
}

/** 删掉除 dist/index.d.ts 外的所有 .d.ts，以及因此变空的目录。 */
function pruneDeclarations(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      pruneDeclarations(full)
      if (fs.readdirSync(full).length === 0) fs.rmdirSync(full)
    } else if (entry.name.endsWith('.d.ts') && full !== entryDeclaration) {
      fs.rmSync(full)
    }
  }
}
