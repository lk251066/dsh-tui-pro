# dsh-tui-pro

[English](README.md) | [简体中文](README.zh-CN.md)

**面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的多会话终端工作台。** 在一个全屏 TUI 中持续维护固定助手和多个活跃项目会话。

[![npm 版本](https://img.shields.io/npm/v/@lk251066/dsh-tui?style=flat-square&color=3b82f6)](https://www.npmjs.com/package/@lk251066/dsh-tui)
[![CI](https://img.shields.io/github/actions/workflow/status/lk251066/dsh-tui-pro/ci.yml?branch=master&style=flat-square&label=CI)](https://github.com/lk251066/dsh-tui-pro/actions/workflows/ci.yml)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)

![dsh-tui-pro 在一个终端工作台中切换持久项目会话](packages/dsh-tui/assets/session-workbench.gif)

[安装](#快速开始) · [最新版本](https://github.com/lk251066/dsh-tui-pro/releases/latest) · [dshfind](https://dshfind.com/zh/plugins/lk251066/dsh-tui-pro) · [反馈问题](https://github.com/lk251066/dsh-tui-pro/issues/new/choose)

## 快速开始

**[候选版 2.0.0-rc.2](https://www.npmjs.com/package/@lk251066/dsh-tui/v/2.0.0-rc.2)** 适配 `@deepseek-ai/dsh@0.3.0-rc.4`。npm 的 `next` 用于候选版，`latest` 保留给稳定版。请准备 Node.js `^24.22.3 || >=26.13.1` 和 pnpm 11.7.0，在仓库根目录执行下列命令。

安装和启动前请将 `DSH_HOME` 指向单独的目录。同一目录下的不同配置会共享会话存储。请备份旧目录，在副本上确认迁移结果后再处理原始数据。需要真实对话时，在仓库外配置 `DEEPSEEK_API_KEY`。

```bash
pnpm --dir compat/dsh-0.3-rc4 install --frozen-lockfile --ignore-scripts
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-203 add @lk251066/dsh-tui@2.0.0-rc.2
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-203 why @lk251066/dsh-tui
node compat/dsh-0.3-rc4/node_modules/@deepseek-ai/dsh/lib/bin.js --profile tui-203
```

在其他项目里启动时，保持相同的 `DSH_HOME`，在项目目录用 `bin.js` 的绝对路径运行最后一条命令。新版沿用宿主保存的模型设置，需在交互终端启动。

也可以从源码安装。先运行 `pnpm install --frozen-lockfile` 和 `pnpm run pack:artifact`，然后将上方 `add` 后的包名改为 `./packages/lk251066-dsh-tui-2.0.0-rc.2.tgz`。

### 2.0.0-rc.2 新功能

- 输入 `/switch` 后按会话标题、工作区、状态或 ID 筛选。也可以输入 `/switch 移动端 登录` 组合查询。按方向键或 PgUp/PgDn 选择，回车切换。Esc 先清空筛选，再按一次退出。编号沿用完整列表，精确匹配的唯一标题、ID 和原有数字快捷指令仍直接切换。
- `/memory list` 在本地查看最近更新的 20 条共享记忆。`/memory search 编辑器` 查找全文或标签，最多显示最近的 20 条匹配。按 `r` 刷新、Esc 关闭。只读查看不会把结果发给模型或写进聊天记录，记忆开关保持原状。

### 旧版安装

插件 1.8.3 继续配合锁定的宿主 0.1.0-rc.8 使用。请给旧版使用独立的 `DSH_HOME`，避免混用两代插件和宿主。

```bash
pnpm --dir compat/rc8 install --frozen-lockfile --ignore-scripts
node compat/rc8/node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile tui-183 add @lk251066/dsh-tui@1.8.3
node compat/rc8/node_modules/@deepseek-ai/dsh/lib/bin.js --profile tui-183
```

这个包同时包含 TUI 插件和 `cordis.patch.yml` profile 配置层，不需要安装第二个 bundle 包。

## 为什么选择这个 TUI

### 一个终端管理多个项目

助手是位于所有项目工作区之外的唯一持久会话。它使用永久工作目录，重启后仍继续同一段对话；上下文达到限制时由 dsh 反复压缩，完整日志和插件内的长期记忆继续保留。活跃项目会话按工作区分组并固定显示在侧边栏中。

### 稳定的全屏工作区

只有聊天记录区域滚动。输入框、当前计划、实时状态、模型、上下文用量和活跃会话保持固定；用户消息、Markdown、思考、工具、diff、计划、todo 和子代理使用紧凑且可区分的样式。

终端标题始终保留当前会话名称。存在正在执行的会话时，标题会显示低频动画和当前运行会话总数，支持该终端协议的环境也会在任务栏显示进度状态。

### 使用原生 DeepSeek Harness 组合

这个包是独立于 dsh 仓库的插件 bundle，不是 Harness 分支。会话、工具、skills、模型、权限、上下文压缩和子代理仍然使用当前 dsh profile 提供的服务。

## 会话工作流

在某个目录启动时，会打开该目录中手动排序最靠前的活跃项目会话。如果不存在，dsh 会新建会话并加入该工作区。

- `/new` 在当前项目中创建另一个会话。
- `/new <路径>` 为另一个项目创建会话。
- `/assistant` 返回固定助手。
- `/switch`、`Alt+Left`、`Alt+Right` 或点击侧边栏可以切换活跃项目会话。
- `/quit` 关闭当前项目会话、保留历史并返回助手。
- `/sessions` 浏览完整历史；`/exit` 关闭整个 TUI。

助手可以管理活跃项目会话，并读取其中已完成的用户和助手对话。隐藏思考、工具过程和未完成输出不会跨会话暴露。

助手最终回复始终完整显示，长内容只通过聊天区域滚动查看。思考和工具正文可以收起，但工具名称、状态和错误始终可见。助手默认启用长期记忆，旧记录不会因达到固定条数而被静默删除；`/memory off` 只停止当前会话使用记忆，不删除已保存内容。

## 交互方式

| 操作 | 指令或按键 |
| --- | --- |
| 当前回合中立即追加消息 | `Enter` |
| 将消息排到下一回合 | `Tab` |
| 取消前取回最新排队消息 | `Esc` |
| 恢复最近一次提交 | 空输入时按 `Up` |
| 浏览当前对话检查点 | 双击 `Esc` |
| 切换工具和上下文正文详情 | `Ctrl+O` |
| 展开已完成的思考 | `Ctrl+R` |
| 选择并复制聊天文本 | 按住鼠标左键拖动 |
| 附加剪贴板图片 | `Alt+V` |
| 控制当前会话记忆 | `/memory`、`/memory on`、`/memory off` |

运行 `/help` 可以查看完整指令。模型、思考等级、skills、主题、设置、权限、问题和审批选择器都在底部固定区域显示，不使用居中弹窗。

## 图片与终端

`@` 可以补全工作区文件。所选模型明确支持图片输入时，`Alt+V` 可附加剪贴板图片。Windows 使用 PowerShell 读取图片，macOS 需要 `pngpaste`，Linux 需要 `wl-paste` 或 `xclip`。

TUI 需要支持 ANSI 转义序列的终端。内部宽度低于 65 列时侧边栏会隐藏，建议终端高度至少为 24 行。

## 配置

```yaml
- id: tui
  name: '@lk251066/dsh-tui'
  config:
    sidebarWidth: 32
    assistantCwd: '/助手目录的绝对路径'
    showReasoning: false
    maxToolOutputLines: 6
```

支持的入口和组合插件导出见[包参考](packages/dsh-tui/README.md)。

## 项目链接

- [npm 包](https://www.npmjs.com/package/@lk251066/dsh-tui)
- [GitHub Releases](https://github.com/lk251066/dsh-tui-pro/releases)
- [社区讨论](https://github.com/lk251066/dsh-tui-pro/discussions)
- [开发环境](DEVELOPMENT.md)
- [验证说明](TESTING.md)
- [变更记录](CHANGELOG.md)
- [参与贡献](CONTRIBUTING.md)

这个插件跟随处于开发者预览阶段的 dsh 版本线。每个版本发布前都会验证源码、npm 打包产物、干净的公开 dsh profile 和真实 Linux PTY。

![包含结构化工具输出和计划进度的完整 dsh-tui-pro 工作台](packages/dsh-tui/assets/overview.png)

## 许可证

[MIT](LICENSE)。基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的原始 TUI 实现。
