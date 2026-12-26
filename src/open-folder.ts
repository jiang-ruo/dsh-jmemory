// dsh-jmemory 宿主端：在系统文件管理器里打开记忆目录。

import { spawn, type SpawnOptions } from 'node:child_process'

// 在系统文件管理器中打开记忆目录。用 detached + stdio: 'ignore' 并 unref 掉子进程：
// 打开窗口是即发即忘的，不能让子进程或管道拖住宿主进程；按平台选系统命令。
export function openFolderInOS(dir: string): void {
  const options: SpawnOptions = { detached: true, stdio: 'ignore' }
  const child =
    process.platform === 'win32'
      ? spawn('explorer.exe', [dir], options)
      : process.platform === 'darwin'
        ? spawn('open', [dir], options)
        : spawn('xdg-open', [dir], options)
  child.on('error', () => {})
  child.unref()
}
