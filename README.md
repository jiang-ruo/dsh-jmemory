# dsh-jmemory

dsh记忆插件，模仿ZCode机制做的记忆功能

## 它做什么

- **两个界面入口。**
  - 左侧导航栏（`sidebar.panellist` → `main`）：**记忆** —— 所有工作区的记忆。
  - 会话标签页（`conversation.view`）：**记忆** —— 当前工作区的记忆。
  - 两处都能查看 / 编辑（文本框）/ 删除（需确认，不可撤销）。没有新建按钮，
    也没有交互式搜索（由模型读索引，zcode 风格）。

## 安装

或者用 DSH 命令行：`dsh plugin --profile <profile> add <本目录>`。

## 开发

```
pnpm install
pnpm build
pnpm typecheck
pnpm test
```
