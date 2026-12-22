import { describe, expect, it, vi } from 'vitest'
import { visibleWidth } from '@earendil-works/pi-tui'
import { SessionSwitchDialog, type SessionSwitchChoice } from '../src/components/dialogs.ts'
import { createPalette } from '../src/components/theme.ts'

const choices: SessionSwitchChoice[] = [
  { title: 'Assistant', id: 'assistant', status: 'idle', current: false },
  { title: '修复登录', workspace: 'Server', id: 'api-east', status: 'running', current: false },
  { title: '修复登录', workspace: 'Mobile App', id: 'ui-west', status: 'idle', current: false },
  { title: '另一个项目', workspace: 'Tools', id: 'local', status: 'stopped', current: true },
]

function setup(query = '', items = choices) {
  const done = vi.fn()
  const cancel = vi.fn()
  const dialog = new SessionSwitchDialog(items, createPalette(false, 'dark'), done, cancel, query)
  return { dialog, done, cancel, screen: () => dialog.render(85).join('\n') }
}

describe('active session filter', () => {
  it('keeps original numbers and confirms only the highlighted duplicate', () => {
    const { dialog, done, screen } = setup('登录')
    expect(screen()).toContain('2/4')
    expect(screen()).toContain('2. 修复登录')
    expect(screen()).toContain('3. 修复登录')
    expect(done).not.toHaveBeenCalled()
    dialog.handleInput('\x1b[B')
    dialog.handleInput('\r')
    expect(done).toHaveBeenCalledWith('ui-west')
  })

  it('matches a workspace and a Chinese title, or an ID, without changing the session order', () => {
    const { dialog, screen, done } = setup()
    for (const c of '修复 MoBile') dialog.handleInput(c)
    expect(screen()).toContain('3. 修复登录')
    expect(screen()).not.toContain('2. 修复登录')
    dialog.handleInput('\x1b')
    for (const c of 'EAST') dialog.handleInput(c)
    expect(screen()).toContain('api-east')
    dialog.handleInput('\r')
    expect(done).toHaveBeenCalledWith('api-east')
  })

  it('ignores Enter on empty results, clears before closing and restores the current row', () => {
    const { dialog, screen, done, cancel } = setup('absent')
    dialog.handleInput('\x1b[A')
    dialog.handleInput('\r')
    expect(done).not.toHaveBeenCalled()
    expect(screen()).toContain('No matching sessions.')
    dialog.handleInput('\x1b')
    expect(cancel).not.toHaveBeenCalled()
    expect(screen()).toContain('→ 4. 另一个项目')
    dialog.handleInput('\x1b')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('does not interpret pasted controls and line breaks as navigation or confirmation', () => {
    const { dialog, screen, done, cancel } = setup()
    dialog.handleInput('\x1b[200~Se')
    dialog.handleInput('\r')
    dialog.handleInput('\x1b[2Jrver\x1b[201~')
    expect(done).not.toHaveBeenCalled()
    expect(screen()).toContain('2. 修复登录')
    expect(screen()).not.toContain('3. 修复登录')
    expect(screen()).not.toContain('\x1b[2J')
    dialog.handleInput('\x03')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('paginates and clips long mixed-width labels in a narrow terminal', () => {
    const items = Array.from({ length: 14 }, (_, i) => ({
      ...choices[1]!, title: '🌲工作区'.repeat(10), id: 'number-' + i,
    }))
    const { dialog, done } = setup('', items)
    dialog.handleInput('\x1b[6~')
    for (const width of [24, 38, 58, 80]) {
      for (const line of dialog.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width)
    }
    dialog.handleInput('\r')
    expect(done).toHaveBeenCalledWith('number-8')
  })
})
