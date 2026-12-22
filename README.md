# dsh-jmemory

A small, self-written, zcode-flavoured file-memory plugin for DSH.

## What it does

- **Memory = plain Markdown files.** One fact per `<slug>.md` under the workspace's
  memory directory, with frontmatter `name` / `description` / `metadata.type`
  (`user | feedback | project | reference`), and a `MEMORY.md` index (one line per
  memory). `[[name]]` links point at related memories.
- **Prompt injection.** `ctx.systemPrompt.section` is re-evaluated on every model
  step: memory rules + the current `MEMORY.md` + the directory path. A write made
  by any session is visible to every other session on its next step.
- **Writes go through two tools.** `memory_save({ name, description, type, content })`
  upserts one memory (validates, de-dupes by name, updates the index line);
  `memory_delete({ name })` removes it. The whole `MEMORY.md` is capped at
  25,000 characters — an over-limit save fails and leaves the old version intact.
- **Two UI entries.**
  - Left nav bar (`sidebar.panellist` → `main`): **记忆** — every workspace's memories.
  - Conversation tab (`conversation.view`): **记忆** — the current workspace's memories.
  - Both can view / edit (textarea) / delete (confirm, no undo). No create button,
    no interactive search (the model reads the index, zcode-style).
- **Storage.** Default is 统一管理 (`unified`):
  `~/.dsh/dsh-jmemory/projects/<projectId>/memory/` (one folder per workspace;
  `<projectId>` is the workspace path slug + a short sha256 hash). The setting
  各个工作区 (`workspace`) puts memory inside the workspace itself:
  `<workspace>/.dsh/dsh-jmemory/projects/<projectId>/memory/`. Nothing is written into git.

## Files

- `index.js` — host half: prompt section, `memory_save` / `memory_delete` tools,
  `/dsh-jmemory/api` HTTP routes (state / memories / save / delete / layout / open).
- `lib/core.js` — pure filesystem helpers (unit-testable, no DSH imports).
- `client.js` — browser half (plain JS through `window.__ModuleLoader__`).
- `cordis.patch.yml` — bundle patch (`- insert: [{ id: dsh-jmemory, name: dsh-jmemory }]`).
- `locale/{en,zh}.json`, `icon.svg` — plugin-page metadata.

## Install

```
plugin_manager action=install_bundle target=<absolute path to this directory>
```

or the DSH CLI: `dsh plugin --profile <profile> add <this directory>`.

## Install from GitHub

Push the contents of this directory to the repository root, then:

```
dsh plugin --profile web add github:<owner>/dsh-jmemory
```

(append `#main` if the branch is not the default). A bundle installed this way
takes effect after restarting `dsh web`. GitHub alone is not indexed by DSH's
plugin search — to be searchable/installable by package name, publish the
package to npm (`npm publish`) or submit the repo to a DSH plugin index.

## Development

```
node --test test/
```
