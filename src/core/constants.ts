// dsh-jmemory 核心：常量。这里不 import 任何 DSH 模块，所以可以用普通 Node 直接做单元测试。

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// ------------------------------------------------------------------ 常量 ---
// package.json 到本文件的相对层级取决于运行形态：源码是 src/core/constants.ts，打包产物是
// dist/index.js（esbuild 单文件）。先按产物位置取，取不到再按源码位置取。
/** 插件/包名的唯一来源：package.json 的 `name` 字段。 */
export const PLUGIN_NAME: string = (() => {
  try {
    return require('../package.json').name
  } catch {
    return require('../../package.json').name
  }
})()

export const MAX_INDEX_CHARS = 25000
// 单条记忆正文上限：一条记忆应该只承载一个事实，写得再长就该拆条。
export const MAX_MEMORY_CHARS = 5000
export const MEMORY_TYPES = ['user', 'feedback', 'project', 'reference']
export const MEMORY_FILE = 'MEMORY.md'
/** 索引文件首行标题：让读到的模型知道下面是记忆摘要，而不是别的列表。 */
export const MEMORY_TITLE = '# 记忆摘要'
export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
