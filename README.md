# dsh-tui-pro

[English](README.md) | [简体中文](README.zh-CN.md)

**A multi-session terminal workbench for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).** Keep a durable Assistant and the project sessions you actively maintain in one full-screen TUI.

[![npm version](https://img.shields.io/npm/v/@lk251066/dsh-tui?style=flat-square&color=3b82f6)](https://www.npmjs.com/package/@lk251066/dsh-tui)
[![CI](https://img.shields.io/github/actions/workflow/status/lk251066/dsh-tui-pro/ci.yml?branch=master&style=flat-square&label=CI)](https://github.com/lk251066/dsh-tui-pro/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

![dsh-tui-pro switching between persistent project sessions in one terminal workbench](packages/dsh-tui/assets/session-workbench.gif)

[Install](#quick-start) · [Latest release](https://github.com/lk251066/dsh-tui-pro/releases/latest) · [dshfind](https://dshfind.com/zh/plugins/lk251066/dsh-tui-pro) · [Report an issue](https://github.com/lk251066/dsh-tui-pro/issues/new/choose)

## Quick start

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

The package owns both the TUI plugin and its `cordis.patch.yml` profile layer. No second bundle package is required.

## Why this TUI

### One terminal, multiple projects

The Assistant is one durable session outside every project workspace. It keeps a permanent working directory and continues the same conversation across launches; bounded context is renewed through dsh compaction while the durable log and plugin-local long-term memory remain available. Active project sessions stay grouped by workspace in the fixed sidebar.

### A stable full-screen canvas

Only the transcript scrolls. The editor, current plan, live status, model, context usage, and active sessions remain in place while user messages, Markdown, thinking, tools, diffs, plans, todos, and subagents use distinct compact treatments.

The terminal title keeps the mounted session name visible. While work is active, a low-frequency spinner and the total number of running sessions appear in the title, and supported terminals also expose a taskbar progress state.

### Native DeepSeek Harness composition

The package is an out-of-tree dsh plugin bundle, not a fork of the harness. Sessions, tools, skills, models, permissions, compaction, and subagents continue to use the services provided by the selected dsh profile.

## Session workflow

Launching from a directory opens its first manually ordered active project session. If the directory has none, dsh creates one and adds it to that workspace.

- `/new` creates another session in the current project.
- `/new <path>` creates a session for another project.
- `/assistant` returns to the fixed Assistant.
- `/switch`, `Alt+Left`, `Alt+Right`, or a sidebar click changes the active project session.
- `/quit` closes the current project session, preserves its history, and returns to the Assistant.
- `/sessions` browses complete history; `/exit` closes the TUI.

The Assistant can manage active project sessions and read their completed user/assistant dialogue. Hidden reasoning, tool traffic, and unfinished output are not exposed across sessions.

Assistant replies always remain fully rendered; transcript scrolling handles long answers. Thinking and tool bodies can collapse, but a tool's identity, status, and failure remain visible. Memory is enabled for the Assistant by default and persists durable user facts without silently evicting older records; `/memory off` removes memory from that session's model context without deleting it.

## Interaction

| Action | Control |
| --- | --- |
| Send immediate steering | `Enter` while a turn is running |
| Queue the next turn | `Tab` |
| Recover the latest queued message | `Esc` before cancellation |
| Recall the latest submission | Empty-input `Up` |
| Browse current-conversation checkpoints | Double `Esc` |
| Toggle tool and context body detail | `Ctrl+O` |
| Expand settled reasoning | `Ctrl+R` |
| Select and copy transcript text | Drag with the left mouse button |
| Attach a clipboard image | `Alt+V` |
| Control session memory | `/memory`, `/memory on`, `/memory off` |

Run `/help` for the complete command list. Models, reasoning effort, skills, themes, settings, permissions, questions, and approvals use the fixed bottom area instead of centered popup windows.

## Images and terminals

`@` completes workspace files. `Alt+V` attaches a clipboard image when the selected model advertises image input. Windows uses PowerShell to read clipboard images, macOS requires `pngpaste`, and Linux requires `wl-paste` or `xclip`.

The TUI requires an ANSI-capable terminal. The sidebar hides below 65 inner columns, and a terminal height of at least 24 rows is recommended.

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

See the [package reference](packages/dsh-tui/README.md) for the supported entry path and exported composition plugins.

## Project links

- [npm package](https://www.npmjs.com/package/@lk251066/dsh-tui)
- [GitHub releases](https://github.com/lk251066/dsh-tui-pro/releases)
- [Community discussions](https://github.com/lk251066/dsh-tui-pro/discussions)
- [Development setup](DEVELOPMENT.md)
- [Verification guide](TESTING.md)
- [Change history](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

This plugin follows the developer-preview dsh release line. Each release is checked from source, from its packed npm artifact, through a clean public dsh profile, and through a real Linux PTY before publication.

![Complete dsh-tui-pro workbench with structured tool output and plan progress](packages/dsh-tui/assets/overview.png)

## License

[MIT](LICENSE). Based on the original TUI implementation from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
