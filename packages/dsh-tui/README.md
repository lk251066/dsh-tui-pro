# @lk251066/dsh-tui

[English](https://github.com/lk251066/dsh-tui-pro#readme) | [简体中文](https://github.com/lk251066/dsh-tui-pro/blob/master/README.zh-CN.md)

A multi-session terminal workbench plugin and profile bundle for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

![dsh-tui-pro switching between persistent project sessions](./assets/session-workbench.gif)

## Install

**[Release candidate 2.0.0-rc.2](https://www.npmjs.com/package/@lk251066/dsh-tui/v/2.0.0-rc.2)** targets `@deepseek-ai/dsh@0.3.0-rc.4`. npm uses `next` for previews and `latest` for stable packages. Run these commands from a [repository checkout](https://github.com/lk251066/dsh-tui-pro) with Node.js `^24.22.3 || >=26.13.1` and pnpm 11.7.0.

Set `DSH_HOME` to a separate directory before installing and launching. Profiles share session storage within a home. Keep a backup of your old home and avoid opening it with the new host until you have tested migration on a copy. Set `DEEPSEEK_API_KEY` outside the checkout for real conversations.

```bash
pnpm --dir compat/dsh-0.3-rc4 install --frozen-lockfile --ignore-scripts
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-203 add @lk251066/dsh-tui@2.0.0-rc.2
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-203 why @lk251066/dsh-tui
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js --profile tui-203
```

For another project, launch from that directory with the absolute path to `bin.js` and the same `DSH_HOME`. The host supplies the saved model selection and owns session storage. Use an interactive terminal.

To build locally, run `pnpm install --frozen-lockfile` and `pnpm run pack:artifact`, then replace the package name after `add` with `./packages/lk251066-dsh-tui-2.0.0-rc.2.tgz`.

### Using 2.0.0-rc.2

- Type in `/switch` to filter active sessions by title, workspace, status or ID. Combine terms with spaces, for example `/switch mobile login`. Move with the arrows or PgUp/PgDn, then press Enter. Esc clears a filter before closing. Numbers keep their original order. Exact unique titles, IDs and numeric shortcuts still switch directly.
- `/memory list` shows the 20 most recently updated shared memories. `/memory search editor` searches all text and tags and shows up to 20 recent matches. Press `r` to refresh or Esc to close. Viewing keeps the session's recall setting unchanged. The results stay out of model requests and chat history.

### Legacy setup

Keep the pinned 0.1.0-rc.8 environment for plugin 1.8.3. Use its own `DSH_HOME`. The two plugin lines require different host versions.

```bash
pnpm --dir compat/rc8 install --frozen-lockfile --ignore-scripts
node compat/rc8/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-183 add @lk251066/dsh-tui@1.8.3
node compat/rc8/node_modules/@deepseek-ai/dsh/lib/bin.js --profile tui-183
```

The package declares its own `dsh.bundle.patch`; a separate bundle package is neither required nor supported.

## Runtime behavior

- Only the transcript scrolls; the input, live status, plan, and sidebar remain fixed.
- The terminal title shows the mounted session and animates the process-wide running-session count; supported terminals also expose taskbar progress.
- One durable Assistant remains outside project workspaces, uses a permanent working directory, and manages active project sessions.
- Project sessions are grouped by workspace, retain their ordering, and resume from the launch directory.
- Enter steers a running turn, Tab queues the next turn, Esc recovers queued input, and double Esc browses checkpoints.
- Model, reasoning effort, image draft, input draft, and memory state remain independent per live session.
- Thinking, tools, code, diffs, plans, todo progress, and subagents use structured renderers.
- Final replies always render in full. Tool bodies have compact and expanded states; tool identity, status, and failures never disappear.
- Model, effort, skill, theme, setting, permission, question, and approval selectors use the fixed bottom area.
- Transcript selection copies plain text without ANSI styles; `Alt+V` attaches clipboard images.

Starting in a project directory resumes its first manually ordered active session or creates one when none exists. `/new` creates another session for the current project, `/new <path>` opens another project, and `/assistant` opens the fixed Assistant. `/quit` closes the current project session while preserving history; `/exit` closes the TUI.

Use `/sessions` for complete history and `/switch` for the compact active-session selector. `Alt+Left` and `Alt+Right` cycle active project sessions. Empty-input `Delete` closes the selected project session.

## Input and media

While the agent runs, Enter sends immediate steering and keeps a receipt visible until the current turn claims or discards it. Tab queues the next turn. Empty Up recalls the latest submission. With an empty editor, Esc restores the latest queued message before a later Esc can cancel the turn.

Drag across transcript text to copy it. `Alt+V` reads a clipboard image into the current session draft. PNG, JPEG, WebP, and GIF are supported; Windows uses PowerShell, macOS requires `pngpaste`, and Linux uses `wl-paste` or `xclip`.

## Commands

The TUI owns `/help`, `/model`, `/effort`, `/clear`, `/details`, `/theme`, `/rename`, `/fork`, `/status`, `/context`, `/agents`, `/jobs`, `/settings`, `/memory`, `/skill`, `/export`, `/sessions`, `/switch`, `/new`, `/assistant`, `/quit`, and `/exit`. The selected dsh composition may register additional commands.

`/skill` opens a searchable bottom selector. `/memory on|off` persists memory state per session; the Assistant defaults on and project sessions default off. Enabled sessions share durable user facts through plugin-local save, search, correction, and deletion tools. The store has no fixed-count eviction; automatic recall remains bounded to keep model context finite.

## Configuration

```yaml
- id: tui
  name: '@lk251066/dsh-tui'
  config:
    sidebarWidth: 32
    assistantCwd: '/absolute/path/to/assistant'
    showReasoning: false
    maxToolOutputLines: 6
```

`assistantCwd` defaults to `$DSH_HOME/assistant`, or `~/.dsh/assistant` when `DSH_HOME` is unset. It is recorded when the fixed Assistant is created; a persisted Assistant resumes with its recorded directory. `sidebarWidth` accepts values of 24 or greater. The sidebar hides below 65 inner columns, and a height of at least 24 rows is recommended.

The package also exports `@lk251066/dsh-tui/prompt`, `@lk251066/dsh-tui/memory`, and `@lk251066/dsh-tui/workspace-agent-loop` for the bundled composition. Treat `cordis.patch.yml` as the supported entry path.

## Development and support

See the repository [development guide](https://github.com/lk251066/dsh-tui-pro/blob/master/DEVELOPMENT.md), [verification guide](https://github.com/lk251066/dsh-tui-pro/blob/master/TESTING.md), and [issue tracker](https://github.com/lk251066/dsh-tui-pro/issues).

## License

[MIT](./LICENSE). Based on the original TUI implementation from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
