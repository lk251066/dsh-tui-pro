/**
 * pi-tui dialog and selector components for the terminal front door: the status
 * card, prompt-context line, model selector, resume picker, and user-question
 * dialog, plus the model-choice and resume-candidate data they present.
 * @module @deepseek-ai/dsh-tui/components/dialogs
 */

import {
  Input,
  Key,
  SelectList,
  Text,
  matchesKey,
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
  type SelectItem,
} from '@earendil-works/pi-tui'
import type { Context } from '@deepseek-ai/cordis'
import {
  type ModelSelection,
} from '@deepseek-ai/dsh-agent'
import type { LlmModelInfo, LlmModelReasoningInfo, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionRecord } from '@deepseek-ai/dsh-session-query'
import type { AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import { BRACKETED_PASTE_END, BRACKETED_PASTE_START, displayInlineText, displayText, sanitizePastedText } from './text.ts'
import { dialogSelectTheme, type Palette } from './theme.ts'
import type { ToolCardVisibility } from './transcript.ts'
import {
  renderTuiPromptTemplate,
  type TuiPromptTemplateToken,
} from '../prompt.ts'

/** A selectable model advertised by a provider, with its display name, description, and reasoning metadata. */
export interface ModelChoice extends ModelSelection {
  modelName: string
  description?: string
  reasoning?: LlmModelReasoningInfo
}

/**
 * The provider/model route and selected reasoning effort resolved from a model dialog.
 */
export interface ModelDialogSelection {
  choice: ModelChoice
  reasoningEffort: ReasoningEffortId | undefined
}

/** One active assistant or project session shown by the fast switcher. */
export interface SessionSwitchChoice {
  readonly id: string
  readonly title: string
  readonly workspace?: string
  readonly status: 'idle' | 'running' | 'stopped'
  readonly current: boolean
}

/** Keep split terminal pastes inside the filter, including embedded Enter/Escape keys. */
class SessionSearchInput extends Input {
  private pendingPaste: string | undefined

  consumePaste(data: string, dispatch: (key: string) => void, changed: () => void): boolean {
    const start = data.indexOf(BRACKETED_PASTE_START)
    if (this.pendingPaste === undefined && start < 0) return false
    if (this.pendingPaste === undefined) {
      const prefix = data.slice(0, start)
      if (prefix !== '') dispatch(prefix)
      this.pendingPaste = data.slice(start + BRACKETED_PASTE_START.length)
    } else {
      this.pendingPaste += data
    }
    const end = this.pendingPaste.indexOf(BRACKETED_PASTE_END)
    if (end < 0) return true
    const pasted = sanitizePastedText(this.pendingPaste.slice(0, end))
    const remaining = this.pendingPaste.slice(end + BRACKETED_PASTE_END.length)
    this.pendingPaste = undefined
    const previous = this.getValue()
    this.handleInput(`${BRACKETED_PASTE_START}${pasted}${BRACKETED_PASTE_END}`)
    if (this.getValue() !== previous) changed()
    if (remaining !== '') dispatch(remaining)
    return true
  }
}

/** Bottom selector for switching among the persistent sidebar's active sessions. */
export class SessionSwitchDialog implements Component {
  private readonly search = new SessionSearchInput()
  private readonly items: SelectItem[]
  private results: SelectItem[] = []
  private list: SelectList
  private readonly currentId: string | undefined

  constructor(
    choices: readonly SessionSwitchChoice[],
    private readonly palette: Palette,
    private readonly done: (id: string) => void,
    private readonly cancel: () => void,
    initialQuery = '',
  ) {
    this.currentId = choices.find(choice => choice.current)?.id
    this.items = choices.map((choice, index) => ({
      value: choice.id,
      // Numbers always refer to the full sidebar order, even when filtered.
      label: `${index + 1}. ${displayInlineText(choice.title)}`,
      description: [
        ...choice.workspace === undefined ? [] : [displayInlineText(choice.workspace)],
        choice.status,
        ...choice.current ? ['current'] : [],
      ].join(' · '),
    }))
    this.search.setValue(sanitizePastedText(initialQuery).replaceAll('\n', ' '))
    this.list = this.buildList()
  }

  private buildList(): SelectList {
    const query = this.search.getValue().trim().toLowerCase()
    const terms = query.split(/\s+/u)
    this.results = query === '' ? this.items : this.items.filter(item => {
      const fields = [item.label, item.description, item.value].join(' ').toLowerCase()
      return terms.every(term => fields.includes(term))
    })
    const list = new SelectList(this.results, 8, dialogSelectTheme(this.palette), {
      minPrimaryColumnWidth: 12, maxPrimaryColumnWidth: 32,
    })
    if (query === '') list.setSelectedIndex(Math.max(0, this.items.findIndex(item => item.value === this.currentId)))
    list.onSelect = item => { this.done(item.value) }
    return list
  }

  invalidate(): void {
    this.list.invalidate()
    this.search.invalidate()
  }

  handleInput(data: string): void {
    if (this.search.consumePaste(data, key => { this.handleInput(key) }, () => {
      this.list = this.buildList()
      this.invalidate()
    })) return
    if (matchesKey(data, Key.ctrl('c'))) {
      this.cancel()
    } else if (matchesKey(data, Key.escape)) {
      if (this.search.getValue() === '') this.cancel()
      else {
        this.search.setValue('')
        this.list = this.buildList()
      }
    } else if (matchesKey(data, Key.up) || matchesKey(data, Key.down) || matchesKey(data, Key.enter)) {
      if (this.results.length > 0) this.list.handleInput(data)
    } else if (matchesKey(data, Key.pageUp) || matchesKey(data, Key.pageDown)) {
      const selected = this.list.getSelectedItem()
      if (selected) this.list.setSelectedIndex(this.results.indexOf(selected) + (matchesKey(data, Key.pageUp) ? -8 : 8))
    } else {
      const previous = this.search.getValue()
      this.search.handleInput(data)
      if (this.search.getValue() !== previous) this.list = this.buildList()
    }
    this.invalidate()
  }

  render(width: number): string[] {
    const inner = Math.max(1, width - 4)
    this.search.focused = true
    const selected = this.list.getSelectedItem()
    const detail = selected
      ? this.palette.dim(`${displayInlineText(selected.value)}  ·  ${selected.description ?? ''}`)
      : this.palette.warning('No matching sessions.')
    const count = `${this.results.length}/${this.items.length}`
    const title = inner < 30 ? `Switch · ${count}` : `Switch active session · ${count}`
    return renderBottomInteraction(title, [
      this.search.render(inner).join(''),
      ...(selected ? this.list.render(inner) : []),
      detail,
      this.palette.dim(this.search.getValue() === ''
        ? '↑/↓ move • Enter switch • Type to filter • Esc cancel'
        : '↑/↓ move • Enter switch • Esc clear'),
    ], width, this.palette)
  }
}

const PROVIDER_DEFAULT_EFFORT = '__provider_default__'

/** Bottom selector over one model's advertised reasoning efforts. */
export class EffortDialog implements Component {
  private readonly list: SelectList
  private readonly efforts = new Map<string, ReasoningEffortId | undefined>()

  constructor(
    private readonly model: string,
    reasoning: LlmModelReasoningInfo,
    current: ReasoningEffortId | undefined,
    private readonly palette: Palette,
    private readonly done: (effort: ReasoningEffortId | undefined) => void,
    private readonly cancel: () => void,
  ) {
    const selected = current ?? reasoning.defaultEffort
    const options: Array<{ value: string; effort: ReasoningEffortId | undefined; label: string }> = [
      ...reasoning.defaultEffort === undefined
        ? [{ value: PROVIDER_DEFAULT_EFFORT, effort: undefined, label: 'Provider default' }]
        : [],
      ...reasoning.efforts.map(effort => ({
        value: effort.id,
        effort: effort.id,
        label: displayText(effort.name),
      })),
    ]
    const items: SelectItem[] = options.map(option => {
      this.efforts.set(option.value, option.effort)
      return {
        value: option.value,
        label: option.label,
        description: [
          ...option.effort === undefined ? [] : [displayText(option.effort)],
          ...option.effort === selected ? ['current'] : [],
        ].join(' — '),
      }
    })
    this.list = new SelectList(items, Math.max(1, items.length), dialogSelectTheme(palette))
    const selectedIndex = options.findIndex(option => option.effort === selected)
    this.list.setSelectedIndex(Math.max(0, selectedIndex))
    this.list.onSelect = (item) => {
      this.done(this.efforts.get(item.value))
    }
    this.list.onCancel = cancel
  }

  invalidate(): void {
    this.list.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.ctrl('c'))) this.cancel()
    else this.list.handleInput(data)
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    return renderBottomInteraction(`Reasoning effort · ${displayText(this.model)}`, [
      ...this.list.render(innerWidth),
      '',
      this.palette.dim('↑/↓ move • Enter select • Esc cancel'),
    ], width, this.palette)
  }
}

/**
 * Format a provider/model target as its `provider/model` label.
 * @param target - The LLM target.
 * @returns The `provider/model` label.
 */
export function targetLabel(target: ModelSelection): string {
  return `${target.provider}/${target.model}`
}

/**
 * Format a target compactly as its model name with any selected reasoning effort appended.
 * @param target - The LLM target.
 * @returns The compact `model [effort]` label.
 */
export function compactTargetLabel(target: ModelSelection): string {
  return `${target.model}${target.reasoningEffort === undefined ? '' : ` ${target.reasoningEffort}`}`
}

/**
 * Resolve the display label for a choice's reasoning effort.
 * @param choice - The model choice carrying advertised reasoning metadata.
 * @param effort - The selected effort, or `undefined` for provider default.
 * @returns The effort's display name, `Default`, or `undefined` when the model has no reasoning metadata.
 */
export function targetReasoningLabel(choice: ModelChoice, effort: ReasoningEffortId | undefined): string | undefined {
  if (effort === undefined) return choice.reasoning === undefined ? undefined : 'Default'
  return choice.reasoning?.efforts.find(candidate => candidate.id === effort)?.name ?? effort
}

/**
 * List every advertised model across registered providers, appending the current
 * target when a provider does not advertise it.
 * @param ctx - Context supplying the LLM service.
 * @param current - The current target, appended when unadvertised.
 * @returns The model choices, flattened across providers.
 */
export async function readModelChoices(
  ctx: Context,
  current: ModelSelection | undefined,
): Promise<ModelChoice[]> {
  const providers = ctx.llm.listProviders()
  const groups = await Promise.all(providers.map(async (provider) => {
    const advertised = await ctx.llm.listModels(provider.id)
    const models: LlmModelInfo[] = [...advertised]
    if (
      current?.provider === provider.id
      && !models.some(model => model.id === current.model)
    ) {
      models.push({ provider: provider.id, id: current.model, name: current.model })
    }
    return Promise.all(models.map(async (model): Promise<ModelChoice> => {
      const reasoning = (await ctx.llm.resolveModelInfo(provider.id, model.id)).reasoning
      return {
        provider: provider.id,
        model: model.id,
        modelName: model.name,
        ...model.description === undefined ? {} : { description: model.description },
        ...reasoning === undefined ? {} : { reasoning },
      }
    }))
  }))
  return groups.flat()
}

/**
 * Format a diagnostic integer with grouping separators.
 * @param value - Integer to format.
 * @returns The grouped decimal string.
 */
export function formatDiagnosticNumber(value: number): string {
  return value.toLocaleString('en-US')
}

/**
 * Format a diagnostic timestamp as an ISO date-time in UTC.
 * @param value - Epoch milliseconds.
 * @returns The formatted UTC timestamp.
 */
export function formatDiagnosticTime(value: number): string {
  return new Date(value).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/u, ' UTC')
}

/**
 * Format a pluralized count for a diagnostic row.
 * @param value - Count.
 * @param singular - Singular noun; an `s` is appended for other counts.
 * @returns The formatted count.
 */
export function formatDiagnosticCount(value: number, singular: string): string {
  return `${String(value)} ${singular}${value === 1 ? '' : 's'}`
}

/**
 * Render a fixed-width filled meter bar for a percentage.
 * @param percent - Percentage in [0, 100].
 * @param palette - Active role palette.
 * @returns The rendered meter.
 */
export function diagnosticMeter(percent: number, palette: Palette): string {
  const width = 16
  const filled = Math.round(Math.min(100, Math.max(0, percent)) / 100 * width)
  return `${palette.dim('[')}${palette.accent('█'.repeat(filled))}${palette.dim(`${'░'.repeat(width - filled)}]`)}`
}

/** Options for {@link contextMeter}; none keeps the legacy bar-only rendering. */
export interface ContextMeterOptions {
  /** Append the occupancy percentage beside the bar, colored by the same pressure tier. */
  readonly percent?: boolean
}

/**
 * Compact 10-cell context-occupancy bar for the prompt row: fill colored by
 * pressure (dim below 60%, warning to 85%, error above), remainder recessed.
 * With `options.percent` the percentage number joins the bar in the same
 * tier color, the way Claude Code's context meter keeps number and bar in one
 * tone; thresholds stay local here (60/85) until the shared module lands.
 */
export function contextMeter(percent: number, palette: Palette, options?: ContextMeterOptions): string {
  const width = 10
  const clamped = Math.min(100, Math.max(0, percent))
  const filled = Math.round(clamped / 100 * width)
  const color = clamped >= 85 ? palette.error : clamped >= 60 ? palette.warning : palette.dim
  // An empty fill renders no escape pair at all (an empty-colored span is an
  // empty dim pair, which downstream consumers treat as a leak).
  const bar = `${filled > 0 ? color('█'.repeat(filled)) : ''}${palette.dim('░'.repeat(width - filled))}`
  if (options?.percent !== true) return bar
  return `${bar} ${color(`${Math.round(clamped)}%`)}`
}

/**
 * Resolve the 0-based option index a `1`-`9` digit key addresses in a select
 * dialog, mirroring Claude Code's number-key direct selection.
 * @param data - Raw key data.
 * @returns The index, or `undefined` when the key is not a digit 1-9.
 */
function digitIndex(data: string): number | undefined {
  if (data.length !== 1 || data < '1' || data > '9') return undefined
  return data.charCodeAt(0) - '1'.charCodeAt(0)
}

/** One `label: value` row of a status card group. */
export type StatusCardRow = readonly [label: string, value: string]

/** Bordered, grouped field card for one point-in-time status snapshot. */
export class StatusCardComponent implements Component {
  constructor(
    private readonly groups: readonly (readonly StatusCardRow[])[],
    private readonly palette: Palette,
  ) {}

  invalidate(): void {}

  render(width: number): string[] {
    const labels = this.groups.flatMap(group => group.map(([label]) => `${label}:`))
    const naturalLabelWidth = Math.max(...labels.map(label => label.length))
    const naturalBodyWidth = Math.max(...this.groups.flatMap(group => group.map(([, value]) =>
      1 + naturalLabelWidth + 2 + visibleWidth(value))))
    const cardWidth = Math.min(
      Math.max(8, width),
      Math.max('Session status'.length + 5, naturalBodyWidth + 4),
    )
    const innerWidth = Math.max(1, cardWidth - 4)
    const labelWidth = Math.min(
      naturalLabelWidth,
      Math.max(1, Math.floor(innerWidth / 3)),
    )
    const body: string[] = []
    for (const [groupIndex, group] of this.groups.entries()) {
      if (groupIndex > 0) body.push('')
      for (const [label, value] of group) {
        const plainLabel = truncateToWidth(`${label}:`, labelWidth, '')
        const prefix = ` ${this.palette.dim(plainLabel.padEnd(labelWidth))}  `
        const continuation = ' '.repeat(1 + labelWidth + 2)
        const valueWidth = Math.max(1, innerWidth - visibleWidth(prefix))
        const wrapped = wrapTextWithAnsi(value, valueWidth)
        for (const [lineIndex, line] of wrapped.entries()) {
          body.push(`${lineIndex === 0 ? prefix : continuation}${line}`)
        }
      }
    }

    const title = truncateToWidth('Session status', Math.max(1, cardWidth - 5), '')
    const topTail = '─'.repeat(Math.max(0, cardWidth - visibleWidth(title) - 5))
    const top = `${this.palette.dim('╭─ ')}${this.palette.bold(this.palette.accent(title))}${this.palette.dim(` ${topTail}╮`)}`
    const lines = [top]
    for (const line of body) {
      const clipped = truncateToWidth(line, innerWidth, '')
      lines.push(`${this.palette.dim('│')} ${clipped}${' '.repeat(Math.max(0, innerWidth - visibleWidth(clipped)))} ${this.palette.dim('│')}`)
    }
    lines.push(this.palette.dim(`╰${'─'.repeat(Math.max(0, cardWidth - 2))}╯`))
    return lines
  }
}

/** The left/right template line rendered above the editor. */
export class PromptContextComponent implements Component {
  constructor(
    private readonly leftTemplate: readonly TuiPromptTemplateToken[],
    private readonly rightTemplate: readonly TuiPromptTemplateToken[],
    private readonly resolve: (name: string) => string | undefined,
  ) {}

  invalidate(): void {}

  /** Keep the model and context visible in deeply nested workspaces. */
  private fitLeftPrompt(capacity: number): string {
    const full = renderTuiPromptTemplate(this.leftTemplate, this.resolve)
    const overflow = visibleWidth(full) - capacity
    if (overflow <= 0) return full

    const paths = this.leftTemplate.filter(token => token.kind === 'value' && token.name === 'cwd').length
    if (paths === 0) return full
    const cwd = this.resolve('cwd')
    if (!cwd) return full

    // Keep the path suffix and read past the last cell for closing ANSI sequences.
    const end = visibleWidth(cwd)
    const start = Math.min(end, Math.ceil(overflow / paths) + 1)
    const short = '…' + sliceByColumn(cwd, start, end - start + 1, true)
    return renderTuiPromptTemplate(this.leftTemplate, name => name === 'cwd' ? short : this.resolve(name))
  }

  render(width: number): string[] {
    const right = truncateToWidth(renderTuiPromptTemplate(this.rightTemplate, this.resolve), width, '')
    const rightWidth = visibleWidth(right)
    const leftCapacity = Math.max(0, width - rightWidth - (rightWidth === 0 ? 0 : 2))
    const left = truncateToWidth(this.fitLeftPrompt(leftCapacity), leftCapacity, '')
    if (rightWidth === 0) return [left]
    const gap = ' '.repeat(Math.max(0, width - visibleWidth(left) - rightWidth))
    return [`${left}${gap}${right}`]
  }
}

/** A user's answer to one question: chosen option labels and an optional custom answer. */
export interface QuestionSelection {
  selected: string[]
  custom?: string
}

/** Frame shape {@link renderDialog} draws around a dialog body. */
export interface RenderDialogOptions {
  /**
   * `round` (the default) draws the full rounded border for strong-interruption
   * dialogs — approvals, confirmations, pickers. `topline` draws Claude Code's
   * browse-pane form instead: a bold title over one full-width accent rule,
   * content padded two columns, and no surrounding border.
   */
  readonly frame?: 'round' | 'topline'
}

/**
 * Render a dialog frame around body lines: by default a rounded border with a
 * titled top edge, or — with `options.frame: 'topline'` — Claude Code's
 * browse-pane form of a bold title over one full-width accent rule.
 * @param title - Dialog title shown in the frame.
 * @param body - Body lines.
 * @param width - Dialog width in columns.
 * @param palette - Active role palette.
 * @param options - Frame selection; defaults to the rounded border.
 * @returns The framed dialog lines.
 */
export function renderDialog(
  title: string,
  body: readonly string[],
  width: number,
  palette: Palette,
  options: RenderDialogOptions = {},
): string[] {
  const innerWidth = Math.max(1, width - 4)
  if (options.frame === 'topline') {
    const lines: string[] = [
      // Claude Code's Pane: one blank row of padding above, a bold title, then
      // a single full-width rule in the accent color and no other chrome.
      '',
      palette.bold(displayText(title)),
      palette.accent('─'.repeat(Math.max(0, width))),
    ]
    for (const line of body) {
      const clipped = truncateToWidth(line, innerWidth, '')
      lines.push(`  ${clipped}`)
    }
    return lines
  }
  const topLabel = ` ${displayText(title)} `
  const top = `╭${topLabel}${'─'.repeat(Math.max(0, width - visibleWidth(topLabel) - 2))}╮`
  const lines: string[] = [palette.accent(top)]
  for (const line of body) {
    const clipped = truncateToWidth(line, innerWidth, '')
    lines.push(`${palette.accent('│')} ${clipped}${' '.repeat(Math.max(0, innerWidth - visibleWidth(clipped)))} ${palette.accent('│')}`)
  }
  lines.push(palette.accent(`╰${'─'.repeat(Math.max(0, width - 2))}╯`))
  return lines
}

/**
 * Render a built-in interaction in the fixed bottom area without modal chrome.
 * @param title - Interaction title.
 * @param body - Selectable rows, supporting text, and key hints.
 * @param width - Available main-column width.
 * @param palette - Active semantic palette.
 * @returns Full-width rows for the workbench's bottom interaction area.
 */
export function renderBottomInteraction(
  title: string,
  body: readonly string[],
  width: number,
  palette: Palette,
): string[] {
  const horizontalPadding = width >= 5 ? 2 : 0
  const innerWidth = Math.max(1, width - horizontalPadding * 2)
  const indent = ' '.repeat(horizontalPadding)
  const lines = [
    '',
    `${indent}${palette.bold(palette.accent(truncateToWidth(displayText(title), innerWidth, '')))}`,
    '',
  ]
  for (const line of body) {
    lines.push(`${indent}${truncateToWidth(line, innerWidth, '')}`)
  }
  return lines
}

/** Keyboard model selector for the bottom interaction area, with filtering and per-model reasoning-effort cycling. */
export class ModelDialog implements Component {
  private list: SelectList
  private readonly filter = new Input()
  private readonly items: Map<string, SelectItem>
  private readonly choices: Map<string, ModelChoice>
  private readonly efforts: Map<string, ReasoningEffortId | undefined>
  private readonly currentValue: string | undefined
  /** The route the dialog opened with; a refresh rebuilds against it. */
  private readonly selection: ModelSelection | undefined
  /** True while an F5 catalog refresh is in flight. */
  private refreshing = false

  constructor(
    choices: readonly ModelChoice[],
    current: ModelSelection | undefined,
    private readonly maxVisible: number,
    private readonly palette: Palette,
    private readonly done: (selection: ModelDialogSelection) => void,
    private readonly cancel: () => void,
    /** F5 re-reads the catalog through this hook and rebuilds the list. */
    private readonly onRefresh?: () => Promise<readonly ModelChoice[]>,
  ) {
    this.items = new Map()
    this.choices = new Map()
    this.efforts = new Map()
    this.currentValue = current === undefined ? undefined : targetLabel(current)
    this.selection = current
    this.rebuildItems(choices, current)
    this.list = this.buildList(this.currentValue)
  }

  /** (Re)build the item/choice/effort tables from a catalog snapshot. */
  private rebuildItems(choices: readonly ModelChoice[], current: ModelSelection | undefined): void {
    this.choices.clear()
    this.efforts.clear()
    this.items.clear()
    for (const choice of choices) {
      const value = targetLabel(choice)
      const isCurrent = current?.provider === choice.provider && current.model === choice.model
      this.choices.set(value, choice)
      this.efforts.set(
        value,
        isCurrent
          ? current.reasoningEffort ?? choice.reasoning?.defaultEffort
          : choice.reasoning?.defaultEffort,
      )
      this.items.set(value, {
        value,
        label: displayText(value),
        description: this.describeChoice(choice, isCurrent),
      })
    }
  }

  /** Build a SelectList over the currently filtered items, selecting `selectValue` when present. */
  private buildList(selectValue: string | undefined): SelectList {
    const items = this.filteredItems()
    const list = new SelectList(items, this.maxVisible, dialogSelectTheme(this.palette))
    const index = selectValue === undefined ? 0 : items.findIndex(item => item.value === selectValue)
    list.setSelectedIndex(Math.max(0, index))
    list.onSelect = (item) => { this.confirm(item) }
    list.onCancel = this.cancel
    return list
  }

  /** Items matching the filter box, as a case-insensitive substring over the label, model name, and description. */
  private filteredItems(): SelectItem[] {
    const query = this.filter.getValue().trim().toLocaleLowerCase()
    if (query === '') return [...this.items.values()]
    return [...this.items.values()].filter((item) => {
      const choice = this.choices.get(item.value)
      /* v8 ignore next -- items and choices share the same keys. */
      if (choice === undefined) return false
      return [item.value, choice.modelName, choice.description ?? '']
        .some(field => field.toLocaleLowerCase().includes(query))
    })
  }

  private confirm(item: SelectItem): void {
    const selected = this.choices.get(item.value)
    /* v8 ignore next -- SelectList only returns values built from `choices`. */
    if (selected === undefined) return
    this.done({ choice: selected, reasoningEffort: this.efforts.get(item.value) })
  }

  private describeChoice(choice: ModelChoice, isCurrent: boolean): string {
    const effortLabel = targetReasoningLabel(choice, this.efforts.get(targetLabel(choice)))
    return [
      displayText(choice.modelName),
      ...choice.description === undefined ? [] : [displayText(choice.description)],
      ...effortLabel === undefined ? [] : [displayText(effortLabel)],
      ...isCurrent ? ['current'] : [],
    ].join(' — ')
  }

  private cycleReasoningEffort(): void {
    const selectedItem = this.list.getSelectedItem()
    /* v8 ignore next -- the dialog is opened only for a non-empty catalog. */
    if (selectedItem === null) return
    const choice = this.choices.get(selectedItem.value)
    if (choice?.reasoning === undefined) return
    const current = this.efforts.get(selectedItem.value)
    const efforts: Array<ReasoningEffortId | undefined> = [
      ...choice.reasoning.defaultEffort === undefined ? [undefined] : [],
      ...choice.reasoning.efforts.map(effort => effort.id),
    ]
    const currentIndex = efforts.indexOf(current)
    const next = efforts[(currentIndex + 1) % efforts.length]
    this.efforts.set(selectedItem.value, next)
    const item = this.items.get(selectedItem.value)
    /* v8 ignore next -- items and choices are constructed from the same values. */
    if (item === undefined) return
    item.description = this.describeChoice(choice, selectedItem.value === this.currentValue)
  }

  invalidate(): void {
    this.filter.invalidate()
    this.list.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.shift(Key.tab))) {
      this.cycleReasoningEffort()
    } else if (matchesKey(data, Key.f5) && this.onRefresh !== undefined && !this.refreshing) {
      // Re-read the advertised catalog without leaving the selector.
      this.refreshing = true
      this.invalidate()
      void this.onRefresh().then(
        (choices) => {
          this.refreshing = false
          this.rebuildItems(choices, this.selection)
          this.list = this.buildList(this.currentValue)
          this.invalidate()
        },
        () => {
          this.refreshing = false
          this.invalidate()
        },
      )
    } else if (matchesKey(data, Key.escape)) {
      if (this.filter.getValue() === '') this.cancel()
      else {
        this.filter.setValue('')
        this.list = this.buildList(undefined)
      }
    } else if (
      matchesKey(data, Key.up)
      || matchesKey(data, Key.down)
      || matchesKey(data, Key.enter)
    ) {
      this.list.handleInput(data)
    } else {
      const previous = this.filter.getValue()
      this.filter.focused = true
      this.filter.handleInput(data)
      if (this.filter.getValue() !== previous) {
        const selected = this.list.getSelectedItem()
        this.list = this.buildList(selected?.value)
      }
    }
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    this.filter.focused = true
    const results = this.filteredItems()
    const filterContent = truncateToWidth(this.filter.render(innerWidth).join(''), innerWidth, '')
    return renderBottomInteraction('Select model', [
      filterContent,
      '',
      ...results.length === 0
        ? [this.palette.dim('  No models match the filter')]
        : this.list.render(innerWidth),
      '',
      this.refreshing
        ? this.palette.dim('refreshing catalog…')
        : this.palette.dim('type to filter • ↑/↓ move • Shift+Tab reasoning • F5 refresh • Enter select • Esc'),
    ], width, this.palette)
  }
}

/** Both transcript-detail dimensions, applied immediately on each Tab. */
export interface DetailsSelection {
  readonly visibility: ToolCardVisibility
  readonly showReasoning: boolean
}

const TOOL_CARD_PHASES: readonly ToolCardVisibility[] = ['collapsed', 'expanded']

/**
 * Keyboard toggle over the two transcript-detail entries — tool-card
 * visibility and reasoning display. Tab cycles the highlighted entry's value
 * and applies it immediately, so the transcript behind the dialog is the live
 * preview; Enter, Esc, or Ctrl+C closes.
 */
export class DetailsDialog implements Component {
  private readonly list: SelectList
  private readonly toolsItem: SelectItem
  private readonly reasoningItem: SelectItem

  constructor(
    private visibility: ToolCardVisibility,
    private showReasoning: boolean,
    private readonly palette: Palette,
    private readonly apply: (selection: DetailsSelection) => void,
    private readonly close: () => void,
  ) {
    this.toolsItem = { value: 'tools', label: 'Tool cards', description: visibility }
    this.reasoningItem = { value: 'reasoning', label: 'Reasoning', description: this.reasoningLabel() }
    this.list = new SelectList([this.toolsItem, this.reasoningItem], 2, dialogSelectTheme(palette))
    this.list.onSelect = close
  }

  private reasoningLabel(): string {
    return this.showReasoning ? 'shown' : 'hidden'
  }

  /** Cycle the highlighted entry one step and apply the new state. */
  private cycle(): void {
    const selected = this.list.getSelectedItem()
    /* v8 ignore next -- the two-entry list always has a selection. */
    if (selected === null) return
    if (selected.value === 'tools') {
      const index = TOOL_CARD_PHASES.indexOf(this.visibility)
      this.visibility = TOOL_CARD_PHASES[(index + 1) % TOOL_CARD_PHASES.length] as ToolCardVisibility
      this.toolsItem.description = this.visibility
    } else {
      this.showReasoning = !this.showReasoning
      this.reasoningItem.description = this.reasoningLabel()
    }
    this.apply({ visibility: this.visibility, showReasoning: this.showReasoning })
  }

  invalidate(): void {
    this.list.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl('c'))) this.close()
    else if (matchesKey(data, Key.tab)) this.cycle()
    else this.list.handleInput(data)
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    return renderBottomInteraction('Transcript details', [
      ...this.list.render(innerWidth),
      '',
      this.palette.dim('↑/↓ move • Tab toggle • Enter/Esc close'),
    ], width, this.palette)
  }
}

/** One `/theme` picker row. */
export interface ThemeChoice {
  name: string
  description: string
  dark: boolean
}

/**
 * A read-only browse dialog over pre-rendered lines, framed by a bold title
 * over one full-width rule (Claude Code's pane form). The body owns a bounded
 * viewport so long diagnostics never disappear below the workbench. Arrow,
 * page, Home, and End keys scroll; Esc/Ctrl+C/q closes; `r` recomputes the body
 * through {@link refresh} when supplied.
 */
export class StaticDialog implements Component {
  private lines: readonly string[]
  private offset = 0
  private renderedRows = 0
  private pageRows = 1

  constructor(
    private readonly title: string,
    lines: readonly string[],
    private readonly palette: Palette,
    private readonly close: () => void,
    private readonly refresh?: () => readonly string[],
    private readonly viewportRows?: () => number,
  ) {
    this.lines = lines
  }

  invalidate(): void {}

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl('c')) || matchesKey(data, 'q')) {
      this.close()
    } else if (matchesKey(data, 'r') && this.refresh !== undefined) {
      this.lines = this.refresh()
      this.offset = 0
    } else if (matchesKey(data, Key.up)) {
      this.scrollBy(-1)
    } else if (matchesKey(data, Key.down)) {
      this.scrollBy(1)
    } else if (matchesKey(data, Key.pageUp)) {
      this.scrollBy(-this.pageRows)
    } else if (matchesKey(data, Key.pageDown)) {
      this.scrollBy(this.pageRows)
    } else if (matchesKey(data, Key.home)) {
      this.offset = 0
    } else if (matchesKey(data, Key.end)) {
      this.offset = this.maxOffset()
    }
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    const wrapped = this.lines.flatMap(line => line === '' ? [''] : wrapTextWithAnsi(line, innerWidth))
    const naturalRows = wrapped.length + 5
    const availableRows = Math.max(1, Math.floor(this.viewportRows?.() ?? naturalRows))
    const footerRows = availableRows >= 5 ? 2 : 0
    this.pageRows = Math.max(1, availableRows - 3 - footerRows)
    this.renderedRows = wrapped.length
    this.offset = Math.min(this.offset, this.maxOffset())
    const visible = wrapped.slice(this.offset, this.offset + this.pageRows)
    const scrolling = wrapped.length > this.pageRows
    const position = scrolling
      ? `${String(this.offset + 1)}-${String(this.offset + visible.length)} of ${String(wrapped.length)} · `
      : ''
    const navigation = scrolling ? '↑/↓ line · PgUp/PgDn page · Home/End · ' : ''
    const refresh = this.refresh === undefined ? '' : 'r refresh · '
    const body = footerRows === 0
      ? visible
      : [...visible, '', this.palette.dim(`${position}${navigation}${refresh}Esc/q close`)]
    return renderDialog(this.title, body, width, this.palette, { frame: 'topline' }).slice(0, availableRows)
  }

  private maxOffset(): number {
    return Math.max(0, this.renderedRows - this.pageRows)
  }

  private scrollBy(rows: number): void {
    this.offset = Math.min(this.maxOffset(), Math.max(0, this.offset + rows))
  }
}

/**
 * The `/rename` sheet: a single-line title editor. Enter renames (empty input
 * rejects with the sheet's own error line), Esc/Ctrl+C closes unchanged.
 */
export class RenameDialog implements Component {
  private readonly input = new Input()
  private error: string | undefined

  constructor(
    initial: string,
    private readonly palette: Palette,
    private readonly submit: (title: string) => void,
    private readonly close: () => void,
  ) {
    this.input.setValue(initial)
    this.input.onSubmit = (value) => {
      const title = value.trim()
      if (title === '') {
        this.error = 'A session title cannot be empty.'
        this.invalidate()
        return
      }
      this.submit(title)
      this.close()
    }
    this.input.onEscape = close
  }

  invalidate(): void {
    this.input.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.ctrl('c'))) {
      this.close()
      return
    }
    this.input.handleInput(data)
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    return renderBottomInteraction('Rename session', [
      ...this.input.render(innerWidth),
      ...this.error === undefined ? [] : ['', this.palette.warning(displayText(this.error))],
      '',
      this.palette.dim('Enter rename • Esc cancel'),
    ], width, this.palette)
  }
}

/**
 * A two-option confirmation (No / Yes) for risky actions — the
 * danger-permission acknowledgement, mirroring Claude Code's bypass-permissions
 * dialog: the safe `No` item is FIRST and focused at open, so Enter alone never
 * accepts the risk. A `\n`-separated message renders its first line as an
 * error-colored warning title and the rest as the warning body. Esc and Ctrl+C
 * cancel.
 */
export class ConfirmDialog implements Component {
  private readonly list: SelectList

  constructor(
    private readonly title: string,
    private readonly message: string,
    private readonly palette: Palette,
    private readonly choose: (confirmed: boolean) => void,
    private readonly close: () => void,
    /** Item focused at open: 0 is the safe `No` item (the default), 1 the risky `Yes` item. */
    defaultIndex = 0,
  ) {
    const items: SelectItem[] = [
      { value: 'cancel', label: 'No, keep restrictions', description: 'keep the current setting' },
      { value: 'confirm', label: 'Yes, I accept', description: 'proceed' },
    ]
    this.list = new SelectList(items, 2, dialogSelectTheme(palette))
    this.list.setSelectedIndex(Math.max(0, Math.min(defaultIndex, items.length - 1)))
    this.list.onSelect = (item) => {
      this.choose(item.value === 'confirm')
      this.close()
    }
    this.list.onCancel = () => {
      this.choose(false)
      this.close()
    }
  }

  invalidate(): void {
    this.list.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.ctrl('c'))) {
      this.choose(false)
      this.close()
    } else {
      this.list.handleInput(data)
    }
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    const lines = this.message.split('\n')
    const messageLines = lines.length === 1
      ? new Text(this.palette.warning(displayText(this.message)), 0, 0).render(innerWidth)
      : [
        // A multi-line message is the Claude-Code-style warning: an error-toned
        // title line over a warning-toned body.
        ...new Text(this.palette.error(displayText(lines[0] as string)), 0, 0).render(innerWidth),
        ...lines.slice(1).flatMap(bodyLine =>
          new Text(this.palette.warning(displayText(bodyLine)), 0, 0).render(innerWidth)),
      ]
    return renderBottomInteraction(this.title, [
      ...messageLines,
      '',
      ...this.list.render(innerWidth),
      '',
      this.palette.dim('↑/↓ move • Enter select • Esc cancel'),
    ], width, this.palette)
  }
}

/** The approval dialog's answer vocabulary (a session grant covers one tool for the TUI's lifetime). */
export type ApprovalChoice = 'allow-once' | 'allow-session' | 'reject'

/** Placeholder shown for the approval footnote while its input is empty. */
const APPROVAL_FEEDBACK_PLACEHOLDER = 'tell the agent what to do differently'

/**
 * The tool-approval prompt: a Claude-Code-style takeover above the editor while
 * a tool call waits on the user's decision. Options carry dim `N.` prefixes and
 * digit keys 1-9 pick them directly; Enter picks the highlighted option; Esc
 * and Ctrl+C reject (the turn keeps running so the model sees the denial).
 * Tab opens the footnote line — an optional instruction submitted alongside the
 * highlighted option; an empty submit passes the option through unchanged, the
 * way Claude Code's "tell Claude what to do differently" does.
 */
export class ApprovalDialog implements Component {
  private readonly list: SelectList
  private readonly headline: readonly string[]
  /** Answer values in list order, addressed by the 1-9 digit keys. */
  private readonly choices: readonly ApprovalChoice[]
  private readonly input = new Input()
  private mode: 'options' | 'feedback' = 'options'

  constructor(
    toolName: string,
    private readonly reason: string | undefined,
    callSummary: string | undefined,
    private readonly palette: Palette,
    private readonly choose: (choice: ApprovalChoice, feedback?: string) => void,
    private readonly close: () => void,
  ) {
    const entries: ReadonlyArray<{ value: ApprovalChoice; label: string; description: string }> = [
      { value: 'allow-once', label: 'Allow once', description: 'run this call' },
      { value: 'allow-session', label: `Always allow ${displayText(toolName)} this session`, description: 'stop asking for this tool' },
      { value: 'reject', label: 'Reject', description: 'deny the call' },
    ]
    this.choices = entries.map(entry => entry.value)
    const items: SelectItem[] = entries.map((entry, index) => ({
      value: entry.value,
      label: `${this.palette.dim(`${index + 1}. `)}${displayText(entry.label)}`,
      description: entry.description,
    }))
    // The session-grant label embeds the tool name, so its primary column
    // widens past SelectList's 32-column default to keep that name on screen.
    this.list = new SelectList(items, items.length, dialogSelectTheme(palette), { maxPrimaryColumnWidth: 40 })
    this.list.setSelectedIndex(0)
    this.list.onSelect = (item) => {
      this.choose(item.value as ApprovalChoice)
      this.close()
    }
    this.list.onCancel = () => {
      this.choose('reject')
      this.close()
    }
    this.input.onSubmit = (value) => {
      // An empty footnote submits the highlighted option unchanged.
      const selected = this.list.getSelectedItem()
      const choice = selected === null ? 'reject' : selected.value as ApprovalChoice
      const feedback = value.trim()
      this.choose(choice, feedback === '' ? undefined : feedback)
      this.close()
    }
    // Esc keeps the draft: re-entering Tab shows what was typed so far.
    this.input.onEscape = () => { this.mode = 'options' }
    this.headline = [
      this.palette.warning(`${displayText(toolName)} needs your approval`),
      ...callSummary === undefined || callSummary === '' ? [] : [this.palette.dim(displayText(callSummary))],
      ...this.reason === undefined || this.reason === '' ? [] : [this.palette.dim(`Reason: ${displayText(this.reason)}`)],
      '',
    ]
  }

  invalidate(): void {
    this.list.invalidate()
    this.input.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.ctrl('c'))) {
      this.choose('reject')
      this.close()
      this.invalidate()
      return
    }
    if (this.mode === 'feedback') {
      // Digits and Tab edit the footnote here; Enter and Esc come back through
      // the input's submit/escape callbacks.
      this.input.focused = true
      this.input.handleInput(data)
      this.invalidate()
      return
    }
    // Tab opens the footnote line without changing the highlighted option.
    if (matchesKey(data, Key.tab)) {
      this.mode = 'feedback'
      this.invalidate()
      return
    }
    // Every option is visible at once, so 1-9 address the list directly; an
    // out-of-range digit falls through to the list, which ignores it.
    const digit = digitIndex(data)
    const choice = digit === undefined ? undefined : this.choices[digit]
    if (choice !== undefined) {
      this.choose(choice)
      this.close()
      this.invalidate()
      return
    }
    this.list.handleInput(data)
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    const wrapped = this.headline.flatMap(line =>
      line === '' ? [''] : new Text(line, 0, 0).render(innerWidth))
    const body: string[] = [...wrapped, ...this.list.render(innerWidth)]
    const hint = this.mode === 'feedback'
      ? 'Enter submit • Esc back'
      : '↑/↓ move • 1-3 select • Tab feedback • Enter confirm • Esc/Ctrl+C reject'
    if (this.mode === 'feedback') {
      this.input.focused = true
      // The Input has no placeholder of its own, so an empty draft renders the
      // dim instruction line in its place.
      const draft = this.input.getValue() === ''
        ? this.palette.dim(`> ${APPROVAL_FEEDBACK_PLACEHOLDER}`)
        : this.input.render(innerWidth).join('')
      body.push('', truncateToWidth(draft, innerWidth, ''))
    }
    return renderBottomInteraction('Approval', [
      ...body,
      '',
      this.palette.dim(hint),
    ], width, this.palette)
  }
}

/**
 * The `/theme` picker: a top-rule pane over the shipped presets. Tab
 * applies the highlighted theme immediately as a live preview behind the
 * dialog; Enter keeps it and closes; Esc/Ctrl+C restores the entry theme.
 */
export class ThemeDialog implements Component {
  private readonly list: SelectList
  private readonly entry: string

  constructor(
    choices: readonly ThemeChoice[],
    current: string,
    private readonly palette: Palette,
    private readonly apply: (name: string) => void,
    private readonly close: () => void,
  ) {
    this.entry = current
    const items: SelectItem[] = choices.map(choice => ({
      value: choice.name,
      label: displayText(choice.name),
      description: [
        displayText(choice.description),
        choice.dark ? 'dark bg' : 'any bg',
        ...choice.name === current ? ['current'] : [],
      ].join(' — '),
    }))
    this.list = new SelectList(items, Math.max(1, choices.length), dialogSelectTheme(palette))
    const index = items.findIndex(item => item.value === current)
    this.list.setSelectedIndex(Math.max(0, index))
    this.list.onSelect = (item) => {
      this.apply(item.value)
      this.close()
    }
    this.list.onCancel = this.restore
  }

  /** Re-apply the theme active when the dialog opened, then close. */
  private restore = (): void => {
    this.apply(this.entry)
    this.close()
  }

  invalidate(): void {
    this.list.invalidate()
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl('c'))) {
      this.restore()
    } else if (matchesKey(data, Key.tab)) {
      // Tab previews: apply the highlighted theme without closing.
      const selected = this.list.getSelectedItem()
      if (selected !== null) this.apply(selected.value)
    } else {
      this.list.handleInput(data)
    }
    this.invalidate()
  }

  render(width: number): string[] {
    const innerWidth = Math.max(1, width - 4)
    return renderBottomInteraction('Theme', [
      ...this.list.render(innerWidth),
      '',
      this.palette.dim('↑/↓ move • Tab preview • Enter keep • Esc restore'),
    ], width, this.palette)
  }
}

/** A resume selector row summarizing one session from metadata and its folded title. */
export interface ResumeCandidate {
  record: SessionRecord
  title: string
  /** Last observed change: live last-event time or artifact mtime, falling back to creation. */
  lastActivityAt: number
  /** Whether the session's workspace is the one the current session runs in, which selects the picker scope that lists it. */
  currentWorkspace: boolean
  /** The session's own workspace as a prompt-style label; the all-workspaces scope shows it per row. */
  workspaceLabel: string
  /** Whether the user deliberately retains this project session in the active workspace list. */
  activeWorkspace: boolean
  /** The personal assistant is always available and cannot be removed from the active list. */
  assistant: boolean
  /** Whether this row is the session currently displayed by the terminal. */
  current: boolean
  disabledReason?: string
}

/**
 * Build one resume selector row from a record, its batch-folded title, and a
 * metadata-derived activity time, deriving the workspace scope and any reason
 * the session cannot be resumed here. A workspace other than the current one
 * is a scope, not a disabled reason: resuming it hands the process off into
 * that directory. Rows carry no per-log detail beyond the title — route and
 * replay validity are checked by the Enter-time preflight against the one
 * chosen log.
 * @param record - The session record.
 * @param title - The session's batch-folded title, absent for an untitled log.
 * @param lastActivityAt - Metadata activity time; absent falls back to the header's creation time.
 * @param currentId - The current session id.
 * @param cwd - The CURRENT session's workspace, which decides the picker scope this row falls in.
 * @param formatWorkspace - Renders THIS record's own cwd as its prompt-style label.
 * @returns The summarized resume candidate.
 */
export function summarizeResumeCandidate(
  record: SessionRecord,
  title: string | undefined,
  lastActivityAt: number | undefined,
  currentId: SessionId,
  cwd: string | undefined,
  formatWorkspace: (cwd: string | undefined) => string,
  activeWorkspace = false,
  assistant = false,
): ResumeCandidate {
  let disabledReason: string | undefined
  if (record.header.cwd === undefined) disabledReason = 'session has no recorded workspace'
  return {
    record,
    title: title ?? 'Untitled session',
    lastActivityAt: lastActivityAt ?? record.header.createdAt,
    currentWorkspace: record.header.cwd === cwd,
    workspaceLabel: formatWorkspace(record.header.cwd),
    activeWorkspace,
    assistant,
    current: record.header.id === currentId,
    ...disabledReason === undefined ? {} : { disabledReason },
  }
}

/** Which workspaces the resume picker currently lists. */
export type ResumeScope = 'active' | 'all'

/**
 * Main-area keyboard browser over detached, preflighted resume summaries.
 *
 * Two scopes over one candidate set: `all` (the default) lists complete
 * history; `active` lists the personal assistant and user-maintained workspace
 * sessions. Tab toggles scopes, Space changes project membership, and Enter opens.
 *
 * The picker opens before the session scan settles: an `undefined` candidate
 * set renders a loading placeholder that keeps input away from the editor,
 * and `setCandidates` swaps the scanned rows in without replacing the overlay.
 */
export class ResumePicker implements Component, Focusable {
  private readonly search = new SessionSearchInput()
  private selectedIndex = 0
  private error = ''
  private scope: ResumeScope = 'all'
  private candidates: readonly ResumeCandidate[] | undefined
  focused = false

  constructor(
    candidates: readonly ResumeCandidate[] | undefined,
    private readonly maxVisible: number,
    private readonly viewportRows: () => number,
    private readonly palette: Palette,
    private readonly done: (candidate: ResumeCandidate) => void,
    private readonly toggleActive: (candidate: ResumeCandidate) => void,
    private readonly cancel: () => void,
  ) {
    this.candidates = candidates
  }

  invalidate(): void {
    this.search.invalidate()
  }

  /**
   * Replace the loading placeholder with the scanned candidate set.
   * @param candidates - the summarized rows the finished scan produced.
   */
  setCandidates(candidates: readonly ResumeCandidate[]): void {
    const selectedId = this.filtered()[this.selectedIndex]?.record.header.id
    this.candidates = candidates
    const selectedIndex = selectedId === undefined
      ? -1
      : this.filtered().findIndex(candidate => candidate.record.header.id === selectedId)
    this.selectedIndex = selectedIndex < 0 ? 0 : selectedIndex
    // A still-loading error is false the moment rows exist.
    this.error = ''
    this.invalidate()
  }

  /** Candidates in the active scope, before the search query narrows them. */
  private scoped(): ResumeCandidate[] {
    const candidates = this.candidates ?? []
    return this.scope === 'all'
      ? [...candidates]
      : candidates.filter(candidate => candidate.activeWorkspace || candidate.assistant)
  }

  private filtered(): ResumeCandidate[] {
    const query = this.search.getValue().trim().toLocaleLowerCase()
    const scoped = this.scoped()
    if (query === '') return scoped
    // The workspace label only distinguishes rows once it is on screen, so it
    // joins the searchable text exactly in the scope that shows it.
    return scoped.filter(candidate => candidate.title.toLocaleLowerCase().includes(query)
      || candidate.record.header.id.toLocaleLowerCase().includes(query)
      || (this.scope === 'all' && candidate.workspaceLabel.toLocaleLowerCase().includes(query)))
  }

  private visibleCandidateCount(): number {
    // The all-workspaces scope adds a per-row workspace line, so a row costs
    // one more terminal row there than in the single-workspace scope.
    const rowHeight = this.scope === 'all' ? 4 : 3
    const candidateBudget = Math.max(1, Math.floor((Math.max(1, this.viewportRows()) - 13) / rowHeight))
    return Math.min(this.maxVisible, candidateBudget)
  }

  handleInput(data: string): void {
    if (this.search.consumePaste(data, key => { this.handleInput(key) }, () => {
      this.selectedIndex = 0
      this.error = ''
      this.invalidate()
    })) return
    const filtered = this.filtered()
    if (matchesKey(data, Key.ctrl('c'))) {
      this.cancel()
      return
    }
    if (matchesKey(data, Key.escape)) {
      if (this.search.getValue() === '') this.cancel()
      else {
        this.search.setValue('')
        this.selectedIndex = 0
        this.error = ''
      }
    } else if (matchesKey(data, Key.up)) {
      this.selectedIndex = filtered.length === 0
        ? 0
        : (this.selectedIndex + filtered.length - 1) % filtered.length
    } else if (matchesKey(data, Key.down)) {
      this.selectedIndex = filtered.length === 0 ? 0 : (this.selectedIndex + 1) % filtered.length
    } else if (matchesKey(data, Key.pageUp)) {
      this.selectedIndex = Math.max(0, this.selectedIndex - this.visibleCandidateCount())
    } else if (matchesKey(data, Key.pageDown)) {
      this.selectedIndex = Math.min(
        Math.max(0, filtered.length - 1),
        this.selectedIndex + this.visibleCandidateCount(),
      )
    } else if (matchesKey(data, Key.tab)) {
      this.scope = this.scope === 'active' ? 'all' : 'active'
      this.search.setValue('')
      this.selectedIndex = 0
      this.error = ''
    } else if (matchesKey(data, Key.space)) {
      const selected = filtered[this.selectedIndex]
      if (this.candidates === undefined) this.error = 'Sessions are still loading.'
      else if (selected === undefined) this.error = 'No session matches this search.'
      else if (selected.assistant) this.error = 'The assistant is always active.'
      else if (selected.disabledReason !== undefined) this.error = selected.disabledReason
      else this.toggleActive(selected)
    } else if (matchesKey(data, Key.enter)) {
      const selected = filtered[this.selectedIndex]
      if (this.candidates === undefined) this.error = 'Sessions are still loading.'
      else if (selected === undefined) this.error = 'No session matches this search.'
      else if (selected.disabledReason !== undefined) this.error = selected.disabledReason
      else this.done(selected)
    } else {
      const previous = this.search.getValue()
      this.search.focused = this.focused
      this.search.handleInput(data)
      if (this.search.getValue() !== previous) {
        this.selectedIndex = 0
        this.error = ''
      }
    }
    this.invalidate()
  }

  /**
   * The scope line under the search box: the active scope with the current
   * workspace it means, and the inactive scope with the count Tab would reveal.
   */
  private renderScopeLine(): string {
    const candidates = this.candidates ?? []
    const activeCount = candidates.filter(candidate => candidate.activeWorkspace || candidate.assistant).length
    const active = this.scope === 'active'
      ? `active workspace (${activeCount})`
      : `all history (${candidates.length})`
    const other = this.scope === 'active'
      ? `all history (${candidates.length})`
      : `active workspace (${activeCount})`
    return `${this.palette.accent(active)}${this.palette.dim(`  ⇥ ${other}`)}`
  }

  render(width: number): string[] {
    this.search.focused = this.focused
    const height = Math.max(1, this.viewportRows())
    const horizontalPadding = width >= 12 ? 2 : 0
    const contentWidth = Math.max(1, width - horizontalPadding * 2)
    const indent = ' '.repeat(horizontalPadding)
    const filtered = this.filtered()
    if (this.selectedIndex >= filtered.length) this.selectedIndex = Math.max(0, filtered.length - 1)
    const selected = filtered[this.selectedIndex]
    const position = selected === undefined ? 0 : this.selectedIndex + 1
    const title = this.candidates === undefined
      ? 'Sessions'
      : `Sessions (${position} of ${filtered.length})`
    const lines: string[] = [
      '',
      `${indent}${this.palette.bold(this.palette.accent(title))}`,
      '',
    ]

    const searchInnerWidth = Math.max(1, contentWidth - 4)
    lines.push(`${indent}${this.palette.dim(`╭${'─'.repeat(Math.max(0, contentWidth - 2))}╮`)}`)
    const searchContent = this.search.render(searchInnerWidth).join('').replace(/^> /u, '⌕ ')
    const clippedSearch = truncateToWidth(searchContent, searchInnerWidth, '')
    lines.push(
      `${indent}${this.palette.dim('│')} ${clippedSearch}${' '.repeat(Math.max(0, searchInnerWidth - visibleWidth(clippedSearch)))} ${this.palette.dim('│')}`,
      `${indent}${this.palette.dim(`╰${'─'.repeat(Math.max(0, contentWidth - 2))}╯`)}`,
      '',
      `${indent}${this.renderScopeLine()}`,
      '',
    )

    const visibleCount = this.visibleCandidateCount()
    const start = Math.max(0, Math.min(
      this.selectedIndex - Math.floor(visibleCount / 2),
      filtered.length - visibleCount,
    ))
    const end = Math.min(filtered.length, start + visibleCount)
    const push = (line: string): void => {
      lines.push(`${indent}${truncateToWidth(line, contentWidth, '…')}`)
    }
    for (let index = start; index < end; index += 1) {
      const candidate = filtered[index] as ResumeCandidate
      const active = index === this.selectedIndex
      const status = [
        candidate.current ? 'current' : undefined,
        candidate.assistant ? 'assistant' : candidate.activeWorkspace ? 'active' : 'history',
        candidate.record.live ? 'live' : undefined,
        candidate.record.persisted ? 'persisted' : undefined,
      ].filter((value): value is string => value !== undefined).join(' · ')
      const lead = `${active ? '❯' : ' '} ${displayText(candidate.title)}`
      push(active ? this.palette.bold(this.palette.accent(lead)) : lead)
      push(this.palette.dim(`  ${new Date(candidate.lastActivityAt).toISOString()} · ${status} · ${displayText(candidate.record.header.id)}`))
      // Only the all-workspaces scope mixes directories, so the per-row
      // workspace is redundant in the scope that already names one.
      if (this.scope === 'all') {
        push(this.palette.dim(`  workspace ${displayText(candidate.workspaceLabel)}`))
      }
      if (candidate.disabledReason !== undefined) {
        push(this.palette.warning(`  unavailable: ${displayText(candidate.disabledReason)}`))
      }
    }
    if (this.candidates === undefined) push(this.palette.dim('Loading sessions…'))
    else if (filtered.length === 0) push(this.palette.warning('No matching sessions.'))
    if (this.error !== '') {
      lines.push('')
      push(this.palette.error(displayText(this.error)))
    }

    const footer = `${indent}${this.palette.dim('Type to search  •  ↑/↓ navigate  •  Tab scope  •  Space activate/remove  •  Enter open  •  Esc cancel')}`
    while (lines.length < height - 2) lines.push('')
    lines.push(footer, '')
    return lines.slice(0, height)
  }
}

interface SelectedBlockPage {
  offset: number
  size: number
  maxOffset: number
}

/** Inline dialog for one user question with option or custom-answer modes. */
export class QuestionDialog implements Component, Focusable {
  private selectedIndex = 0
  private selected = new Set<number>()
  private headerPage: SelectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
  private selectedBlockPage: SelectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
  /**
   * The option index window the last render showed, `[start, end)`. Digit keys
   * 1-9 address the RENDERED `N.` numbers — absolute option indices — and only
   * inside this window; until a first render narrows it, all options count as
   * visible.
   */
  private visibleRange: { start: number; end: number }
  private mode: 'options' | 'custom'
  private error = ''
  private readonly input = new Input()
  private readonly options: NonNullable<AskUserQuestionItem['options']>
  focused = false

  constructor(
    private readonly question: AskUserQuestionItem,
    private readonly position: number,
    private readonly total: number,
    private readonly unanswered: number,
    private readonly maxVisible: number,
    private readonly maxHeight: () => number,
    private readonly palette: Palette,
    private readonly done: (selection: QuestionSelection) => void,
    private readonly cancel: () => void,
  ) {
    this.options = question.options ?? []
    this.visibleRange = { start: 0, end: this.options.length }
    this.mode = this.options.length > 0 ? 'options' : 'custom'
    this.input.onSubmit = (value) => { this.submitCustom(value) }
    this.input.onEscape = () => {
      if (this.options.length > 0) {
        this.mode = 'options'
        this.error = ''
      } else {
        this.cancel()
      }
    }
  }

  invalidate(): void {
    this.input.invalidate()
  }

  handleInput(data: string): void {
    this.invalidate()
    if (matchesKey(data, Key.pageUp)) {
      this.pageBackward()
      return
    }
    if (matchesKey(data, Key.pageDown)) {
      this.pageForward()
      return
    }
    if (this.mode === 'custom') {
      this.input.focused = this.focused
      this.input.handleInput(data)
      return
    }
    const options = this.options
    const digit = digitIndex(data)
    if (digit !== undefined) {
      this.selectByDigit(digit)
      return
    }
    if (matchesKey(data, Key.up)) {
      this.selectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
      this.selectedIndex = this.selectedIndex === 0 ? options.length - 1 : this.selectedIndex - 1
    } else if (matchesKey(data, Key.down)) {
      this.selectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
      this.selectedIndex = this.selectedIndex === options.length - 1 ? 0 : this.selectedIndex + 1
    } else if (matchesKey(data, Key.space) && this.question.multiSelect) {
      if (this.selected.has(this.selectedIndex)) this.selected.delete(this.selectedIndex)
      else this.selected.add(this.selectedIndex)
    } else if (matchesKey(data, Key.enter)) {
      this.submitOptions()
    } else if (matchesKey(data, Key.tab) || data.toLowerCase() === 'c') {
      this.mode = 'custom'
      this.selectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
      this.error = ''
    } else if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl('c'))) {
      this.cancel()
    }
  }

  /** Submit the options-mode selection (Enter, and digit direct-select on single-select questions). */
  private submitOptions(): void {
    const options = this.options
    const selected = this.question.multiSelect
      ? this.selectedOptionLabels()
      : [options[this.selectedIndex]?.label].filter((label): label is string => label !== undefined)
    const custom = this.question.multiSelect ? this.input.getValue().trim() : ''
    if (selected.length === 0 && custom === '') {
      this.error = 'Select at least one option, or press Tab for a custom answer.'
      return
    }
    this.done({ selected, ...(custom === '' ? {} : { custom }) })
  }

  /**
   * Apply a 1-9 direct-select key to the option rendered with that number:
   * single-select confirms the option (move + Enter in one key), multi-select
   * toggles its checkmark. A number outside the rendered window is ignored.
   */
  private selectByDigit(index: number): void {
    if (index < this.visibleRange.start || index >= this.visibleRange.end) return
    if (this.question.multiSelect) {
      if (this.selected.has(index)) this.selected.delete(index)
      else this.selected.add(index)
      return
    }
    this.selectedIndex = index
    this.submitOptions()
  }

  private submitCustom(value: string): void {
    const custom = value.trim()
    if (custom === '') {
      this.error = 'Enter an answer before submitting.'
      return
    }
    this.done({
      selected: this.question.multiSelect ? this.selectedOptionLabels() : [],
      custom,
    })
  }

  private selectedOptionLabels(): string[] {
    return [...this.selected]
      .sort((a, b) => a - b)
      .map(index => this.options[index]?.label)
      .filter((label): label is string => label !== undefined)
  }

  /** Page backward through an oversized option, then through question detail. */
  private pageBackward(): void {
    if (this.mode === 'options' && this.selectedBlockPage.offset > 0) {
      this.selectedBlockPage = {
        ...this.selectedBlockPage,
        offset: Math.max(0, this.selectedBlockPage.offset - this.selectedBlockPage.size),
      }
      return
    }
    this.headerPage = {
      ...this.headerPage,
      offset: Math.max(0, this.headerPage.offset - this.headerPage.size),
    }
  }

  /** Page forward through question detail, then through an oversized option. */
  private pageForward(): void {
    if (this.headerPage.offset < this.headerPage.maxOffset) {
      this.headerPage = {
        ...this.headerPage,
        offset: Math.min(
          this.headerPage.maxOffset,
          this.headerPage.offset + this.headerPage.size,
        ),
      }
      return
    }
    if (this.mode === 'custom') return
    this.selectedBlockPage = {
      ...this.selectedBlockPage,
      offset: Math.min(
        this.selectedBlockPage.maxOffset,
        this.selectedBlockPage.offset + this.selectedBlockPage.size,
      ),
    }
  }

  render(width: number): string[] {
    this.input.focused = this.focused
    const horizontalPadding = Math.min(2, Math.max(0, Math.floor((width - 1) / 2)))
    const innerWidth = Math.max(1, width - horizontalPadding * 2)
    const header = `Question ${this.position}/${this.total} (${this.unanswered} unanswered)${this.question.header === undefined ? '' : ` · ${displayText(this.question.header)}`}`
    const questionLines = wrapTextWithAnsi(
      this.palette.text(displayText(this.question.question)),
      innerWidth,
    )
    const contentLines = [...questionLines]
    const headerLines: string[] = [
      ...wrapTextWithAnsi(this.palette.dim(header), innerWidth),
      ...questionLines,
    ]
    // Supporting detail (e.g. the full plan under review) renders between the
    // question and the answer surface, kept out of option labels.
    if (this.question.detail !== undefined) {
      headerLines.push('')
      contentLines.push('')
      for (const line of wrapTextWithAnsi(displayText(this.question.detail), innerWidth)) {
        headerLines.push(line)
        contentLines.push(line)
      }
    }
    headerLines.push('')

    const customControls = [
      ...(this.options.length > 0 && this.question.multiSelect ? [`${this.selected.size} selected`] : []),
      'Enter submit',
      this.options.length > 0 ? 'Esc options' : 'Esc cancel',
    ]
    const customHint = this.palette.dim(customControls.join(' • '))
    const footerLines: string[] = []
    if (this.mode === 'custom') {
      for (const line of this.input.render(innerWidth)) footerLines.push(line)
      for (const line of wrapTextWithAnsi(customHint, innerWidth)) footerLines.push(line)
    } else {
      const controls = [
        'Tab custom answer',
        ...(this.options.length > 1 ? ['↑/↓ navigate'] : []),
        ...(this.question.multiSelect ? ['Space toggle'] : []),
        'Enter submit',
        'Esc interrupt',
      ]
      const hint = this.palette.dim(controls.join(' • '))
      for (const line of wrapTextWithAnsi(hint, innerWidth)) footerLines.push(line)
    }
    if (this.error) {
      for (const line of wrapTextWithAnsi(this.palette.error(this.error), innerWidth)) footerLines.push(line)
    }
    const positionLines = this.mode === 'options' && this.options.length > this.maxVisible
      ? [this.palette.dim(`${this.selectedIndex + 1}/${this.options.length}`)]
      : []

    // Options receive only the rows left after fixed chrome and outer padding.
    // The final height window handles fixed chrome that cannot fit even alone.
    const paddingRows = 2
    const maxHeight = this.maxHeight()
    const availableForOptions = Math.max(
      this.mode === 'options' ? 4 : 1,
      maxHeight - paddingRows - headerLines.length - positionLines.length - footerLines.length,
    )

    const body: string[] = [...headerLines]
    const optionLines: string[] = []
    if (this.mode === 'custom') {
      for (const line of footerLines) body.push(line)
    } else {
      const optionBlocks = this.options.map((option, index) => this.renderOptionBlock(option, index, innerWidth))
      const { visibleBlocks, hiddenBefore, hiddenAfter } = this.windowBlocks(optionBlocks, availableForOptions, innerWidth)
      // The digit keys address what this render actually shows, so the input
      // handler reads the window back from here.
      this.visibleRange = { start: hiddenBefore, end: this.options.length - hiddenAfter }
      if (hiddenBefore > 0) optionLines.push(this.palette.dim(`↑ ${hiddenBefore} more`))
      for (const block of visibleBlocks) {
        for (const line of block) optionLines.push(line)
      }
      if (hiddenAfter > 0) optionLines.push(this.palette.dim(`↓ ${hiddenAfter} more`))
      for (const line of optionLines) body.push(line)
      for (const line of positionLines) body.push(line)
      for (const line of footerLines) body.push(line)
    }

    const rows = ['', ...body, '']
    let visibleRows = rows
    if (rows.length <= maxHeight) this.headerPage = { offset: 0, size: 1, maxOffset: 0 }
    if (rows.length > maxHeight && this.mode === 'options' && maxHeight >= 6) {
      const headerBudget = Math.max(
        0,
        maxHeight - optionLines.length - (this.error === '' ? 1 : 2),
      )
      const compactFooter = [
        ...this.error === ''
          ? []
          : [truncateToWidth(this.palette.error(`Error: ${this.error}`), innerWidth, '…')],
        this.compactOptionControls(
          innerWidth,
          headerBudget === 1 && contentLines.length > headerBudget,
        ),
      ]
      const compactHeader = this.compactQuestionHeader(contentLines, headerBudget, innerWidth)
      visibleRows = [...compactHeader, ...optionLines, ...compactFooter]
    } else if (rows.length > maxHeight && this.mode === 'custom' && maxHeight >= 2) {
      const compactFooterSource = [
        ...this.input.render(innerWidth),
        this.compactCustomControls(innerWidth),
        ...this.error === ''
          ? []
          : [truncateToWidth(this.palette.error(this.error), innerWidth, '…')],
      ]
      const footerBudget = Math.max(1, maxHeight - 1)
      const compactFooter = compactFooterSource.length <= footerBudget
        ? compactFooterSource
        : footerBudget === 1
          ? compactFooterSource.slice(0, 1)
          : [
            ...compactFooterSource.slice(0, 1),
            ...compactFooterSource.slice(-(footerBudget - 1)),
          ]
      const compactHeader = this.compactQuestionHeader(
        contentLines,
        Math.max(0, maxHeight - compactFooter.length),
        innerWidth,
      )
      visibleRows = [...compactHeader, ...compactFooter]
    }
    if (visibleRows.length > maxHeight) {
      visibleRows = maxHeight === 1
        ? [this.palette.dim(`↑ ${visibleRows.length} lines hidden`)]
        : [
          this.palette.dim(`↑ ${visibleRows.length - maxHeight + 1} lines hidden`),
          ...visibleRows.slice(-(maxHeight - 1)),
        ]
    }
    return visibleRows.map((line) => {
      const bounded = truncateToWidth(line, innerWidth, '…')
      const pad = ' '.repeat(Math.max(0, innerWidth - visibleWidth(bounded)))
      const outerPad = ' '.repeat(horizontalPadding)
      return `${outerPad}${bounded}${pad}${outerPad}`
    })
  }

  /** Render one option as wrapped label and indented description lines. */
  private renderOptionBlock(
    option: NonNullable<AskUserQuestionItem['options']>[number],
    index: number,
    innerWidth: number,
  ): string[] {
    const cursor = index === this.selectedIndex ? '›' : ' '
    const number = `${index + 1}. `
    const mark = this.question.multiSelect
      ? this.selected.has(index) ? '[x] ' : '[ ] '
      : ''
    const labelPrefixPlain = ` ${cursor} ${number}${mark}`
    const labelPrefixWidth = visibleWidth(labelPrefixPlain)
    const labelBodyWidth = Math.max(1, innerWidth - labelPrefixWidth)
    const labelLines = wrapTextWithAnsi(displayText(option.label), labelBodyWidth)
    const continuation = ' '.repeat(labelPrefixWidth)
    const lines: string[] = []
    for (const [lineIndex, labelLine] of labelLines.entries()) {
      const prefix = lineIndex === 0 ? labelPrefixPlain : continuation
      const composed = `${prefix}${labelLine}`
      lines.push(index === this.selectedIndex ? this.palette.bold(this.palette.accent(composed)) : composed)
    }
    if (option.description !== undefined) {
      const descIndent = ' '.repeat(labelPrefixWidth)
      const descBodyWidth = Math.max(1, innerWidth - labelPrefixWidth)
      const descLines = wrapTextWithAnsi(displayText(option.description), descBodyWidth)
      for (const descLine of descLines) lines.push(`${descIndent}${this.palette.dim(descLine)}`)
    }
    return lines
  }

  /** Keep the question visible when fixed chrome must be compacted. */
  private compactQuestionHeader(
    contentLines: readonly string[],
    budget: number,
    innerWidth: number,
  ): string[] {
    if (budget <= 0) return []
    if (contentLines.length <= budget) {
      this.headerPage = { offset: 0, size: 1, maxOffset: 0 }
      return [...contentLines]
    }
    const pageSize = Math.max(1, budget - 1)
    const maxOffset = Math.max(0, contentLines.length - pageSize)
    const offset = Math.min(this.headerPage.offset, maxOffset)
    this.headerPage = { offset, size: pageSize, maxOffset }
    const keptLines = contentLines.slice(offset, offset + pageSize)
    if (budget === 1) {
      // A page is non-empty because pageSize is one and offset is clamped inside contentLines.
      return [keptLines[0] as string]
    }
    return [
      ...keptLines,
      this.pagerStatus(offset + 1, offset + keptLines.length, contentLines.length, innerWidth),
    ]
  }

  /** Keep Page Up / Page Down discoverable when a full pager status cannot fit. */
  private pagerStatus(first: number, last: number, total: number, innerWidth: number): string {
    const full = `… lines ${first}-${last}/${total} • PgUp/PgDn`
    const compact = `PgUp/PgDn ${first}/${total}`
    return this.palette.dim(truncateToWidth(
      visibleWidth(full) <= innerWidth ? full : compact,
      innerWidth,
      '…',
    ))
  }

  /** Render custom-mode controls on one row when the header must compact. */
  private compactCustomControls(innerWidth: number): string {
    const controls = this.options.length > 0
      ? 'Enter submit • Esc options'
      : 'Enter submit • Esc cancel'
    const fallback = this.options.length > 0 ? '↵ Esc options' : 'Enter Esc cancel'
    const line = visibleWidth(controls) <= innerWidth ? controls : fallback
    return this.palette.dim(truncateToWidth(line, innerWidth, '…'))
  }

  /** Render a one-row option footer that retains every mode-specific control. */
  private compactOptionControls(innerWidth: number, showPager = false): string {
    const controls = [
      ...(this.options.length > 1 ? ['↑/↓'] : []),
      'Tab custom',
      ...(this.question.multiSelect ? ['Space toggle'] : []),
      'Enter',
      'Esc interrupt',
      ...(showPager ? ['PgUp/PgDn'] : []),
    ].join(' • ')
    const optionNavigation = this.options.length > 1 ? '↑↓ ' : ''
    const fallback = showPager
      ? `P↑↓ ${optionNavigation}Tab${this.question.multiSelect ? ' S' : ''}↵Esc`
      : this.question.multiSelect ? `${optionNavigation}Tab Sp ↵Esc` : `${optionNavigation}Tab ↵ Esc`
    const line = visibleWidth(controls) <= innerWidth ? controls : fallback
    return this.palette.dim(truncateToWidth(line, innerWidth, '…'))
  }

  /**
   * Choose option blocks that fit while keeping the selected option visible.
   * Omitted blocks are counted at each end for explicit overflow markers.
   */
  private windowBlocks(
    blocks: readonly string[][],
    budget: number,
    innerWidth: number,
  ): { visibleBlocks: string[][]; hiddenBefore: number; hiddenAfter: number } {
    const totalLines = blocks.reduce((sum, block) => sum + block.length, 0)
    if (totalLines <= budget && blocks.length <= this.maxVisible) {
      return { visibleBlocks: [...blocks], hiddenBefore: 0, hiddenAfter: 0 }
    }
    // `blocks` is dense and selectedIndex is derived from the same options.
    let start = this.selectedIndex
    let end = this.selectedIndex + 1
    /* v8 ignore next -- selectedIndex stays inside [0, options.length). */
    let used = blocks[this.selectedIndex]?.length ?? 0
    const markerLines = (before: number, after: number): number =>
      (before > 0 ? 1 : 0) + (after > 0 ? 1 : 0)
    const fits = (nextStart: number, nextEnd: number, nextUsed: number): boolean =>
      nextEnd - nextStart <= this.maxVisible
      && nextUsed + markerLines(nextStart, blocks.length - nextEnd) <= budget
    const selectedMarkers = markerLines(start, blocks.length - end)
    if (used + selectedMarkers > budget) {
      /* v8 ignore next -- selectedIndex stays inside [0, options.length). */
      const selectedBlock = blocks[this.selectedIndex] ?? []
      const hiddenBefore = start
      const hiddenAfter = blocks.length - end
      const pageSize = budget - selectedMarkers - 1
      const maxOffset = Math.max(0, selectedBlock.length - pageSize)
      const offset = Math.min(this.selectedBlockPage.offset, maxOffset)
      this.selectedBlockPage = { offset, size: pageSize, maxOffset }
      const keptLines = selectedBlock.slice(offset, offset + pageSize)
      const first = offset + 1
      const last = offset + keptLines.length
      const overflow = this.pagerStatus(first, last, selectedBlock.length, innerWidth)
      return {
        visibleBlocks: [[...keptLines, overflow]],
        hiddenBefore,
        hiddenAfter,
      }
    }
    this.selectedBlockPage = { offset: 0, size: 1, maxOffset: 0 }
    let expanded = true
    while (expanded && (start > 0 || end < blocks.length)) {
      expanded = false
      if (end < blocks.length) {
        /* v8 ignore next -- guarded by `end < blocks.length` above. */
        const next = blocks[end]?.length ?? 0
        if (fits(start, end + 1, used + next)) {
          used += next
          end += 1
          expanded = true
          continue
        }
      }
      if (start > 0) {
        /* v8 ignore next -- guarded by `start > 0` above. */
        const previous = blocks[start - 1]?.length ?? 0
        if (fits(start - 1, end, used + previous)) {
          used += previous
          start -= 1
          expanded = true
        }
      }
    }
    return {
      visibleBlocks: blocks.slice(start, end),
      hiddenBefore: start,
      hiddenAfter: blocks.length - end,
    }
  }
}
